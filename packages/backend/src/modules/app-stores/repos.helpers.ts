import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import httpModule from 'node:http';
import https from 'node:https';
import path from 'node:path';
import { ConfigurationService } from '@/core/config/configuration.service';
import { FilesystemService } from '@/core/filesystem/filesystem.service';
import { LoggerService } from '@/core/logger/logger.service';
import { Injectable } from '@nestjs/common';
import * as Sentry from '@sentry/nestjs';
import git from 'isomorphic-git';
import http from 'isomorphic-git/http/node';

// Custom HTTP/HTTPS agents for isomorphic-git to prevent socket timeouts and stale keep-alive connections.
// Node.js 19+ enables keepAlive: true and sets a 5000ms default socket timeout on https.globalAgent.
// By setting keepAlive: false and timeout: 120s, git requests avoid using the restrictive 5s global agent
// and do not reuse stale sockets after days of running between 12-hour cron pulls.
export const gitHttpsAgent = new https.Agent({
  keepAlive: false,
  timeout: 120_000,
});

export const gitHttpAgent = new httpModule.Agent({
  keepAlive: false,
  timeout: 120_000,
});

export const gitHttp = {
  request(req: Parameters<typeof http.request>[0]) {
    const isHttps = req.url.startsWith('https:');
    return http.request({
      ...req,
      agent: req.agent ?? (isHttps ? gitHttpsAgent : gitHttpAgent),
    });
  },
};

@Injectable()
export class ReposHelpers {
  constructor(
    private readonly logger: LoggerService,
    private readonly configuration: ConfigurationService,
    private readonly filesystem: FilesystemService,
  ) {}

  /**
   * Given a repo url, return a hash of it to be used as a folder name
   *
   * @param {string} repoUrl
   */
  public getRepoHash(repoUrl: string) {
    const hash = crypto.createHash('sha256');
    hash.update(repoUrl);
    return hash.digest('hex');
  }

  /**
   * Extracts the base URL and branch from a repository URL.
   * @param repoUrl The repository URL.
   * @returns An array containing the base URL and branch, or just the base URL if no branch is found.
   */
  private getRepoBaseUrlAndBranch(repoUrl: string) {
    const treeIndex = repoUrl.indexOf('/tree/');

    if (treeIndex !== -1) {
      const baseUrl = repoUrl.substring(0, treeIndex);
      const branch = repoUrl.substring(treeIndex + '/tree/'.length);
      return [baseUrl, branch];
    }

    return [repoUrl, undefined];
  }

  /**
   * Error handler for repo operations
   * @param {unknown} err
   */
  private handleRepoError(err: unknown) {
    Sentry.captureException(err);

    if (err instanceof Error) {
      this.logger.error(err);
      return { success: false, message: err.message };
    }

    return { success: false, message: `An error occurred: ${String(err)}` };
  }

  /**
   * Ensure directory exists and has correct permissions
   * @param {string} dirPath
   */
  private async ensureDirectoryWithPermissions(dirPath: string): Promise<void> {
    if (!(await this.filesystem.pathExists(dirPath))) {
      await fs.promises.mkdir(dirPath, { recursive: true });
    }

    await fs.promises.chmod(dirPath, 0o755);
    execFileSync('git', ['config', '--global', '--add', 'safe.directory', dirPath], {
      stdio: 'ignore',
    });
  }

  /**
   * Remove any stale git lockfiles left behind if a previous operation was aborted
   *
   * @param {string} repoPath
   */
  private async cleanStaleLocks(repoPath: string): Promise<void> {
    const gitDir = path.join(repoPath, '.git');
    if (!(await this.filesystem.pathExists(gitDir))) {
      return;
    }

    const lockFiles = [
      path.join(gitDir, 'FETCH_HEAD.lock'),
      path.join(gitDir, 'index.lock'),
      path.join(gitDir, 'HEAD.lock'),
      path.join(gitDir, 'config.lock'),
    ];

    for (const lockFile of lockFiles) {
      try {
        if (await this.filesystem.pathExists(lockFile)) {
          this.logger.warn(`Removing stale lockfile: ${lockFile}`);
          await fs.promises.unlink(lockFile);
        }
      } catch {
        // ignore if can't unlink
      }
    }
  }

  /**
   * Given a repo url, clone it to the repos folder if it doesn't exist
   *
   * @param {string} url
   */
  public async cloneRepo(url: string, id: string) {
    try {
      const { dataDir } = this.configuration.get('directories');
      const repoPath = path.join(dataDir, 'repos', id);

      if (await this.filesystem.pathExists(repoPath)) {
        await this.ensureDirectoryWithPermissions(path.dirname(repoPath));
        this.logger.debug(`Repo ${url} already exists`);
        return { success: true, message: '' };
      }

      const [repoUrl, branch] = this.getRepoBaseUrlAndBranch(url);

      if (!repoUrl) {
        this.logger.error(`Invalid repo URL: ${url}`);
        return { success: false, message: `Invalid repo URL: ${url}` };
      }

      this.logger.debug(`Cloning repo ${repoUrl}${branch ? ` on branch ${branch}` : ''} to ${repoPath}`);

      await this.ensureDirectoryWithPermissions(path.dirname(repoPath));
      await git.clone({
        fs,
        http: gitHttp,
        dir: repoPath,
        url: repoUrl,
        singleBranch: true,
        depth: 1,
        ref: branch || undefined,
      });

      this.logger.info(`Cloned repo ${repoUrl} to ${repoPath}`);
      return { success: true, message: '' };
    } catch (err) {
      return this.handleRepoError(err);
    }
  }

  /**
   * Given a repo url, pull it to the repos folder if it exists
   *
   * @param {string} repoUrl
   */
  public async pullRepo(repoUrl: string, slug: string) {
    const { dataDir } = this.configuration.get('directories');
    const repoPath = path.join(dataDir, 'repos', slug);

    try {
      const cloneResult = await this.cloneRepo(repoUrl, slug);
      if (!cloneResult.success) {
        return cloneResult;
      }

      const [remoteUrl] = this.getRepoBaseUrlAndBranch(repoUrl);

      if (!(await this.filesystem.pathExists(repoPath))) {
        this.logger.info(`Repo ${repoUrl} does not exist`);
        return { success: false, message: `Repo ${repoUrl} does not exist` };
      }

      this.logger.debug(`Pulling repo ${repoUrl} to ${repoPath}`);

      await this.cleanStaleLocks(repoPath);

      const currentBranch = await git.currentBranch({
        fs,
        dir: repoPath,
        fullname: false,
      });
      if (!currentBranch) {
        this.logger.warn(`No current branch found for repo ${repoUrl}. Deleting and re-cloning.`);
        await this.deleteRepo(slug);
        return this.cloneRepo(repoUrl, slug);
      }
      const remoteBranchRef = `origin/${currentBranch}`;

      let fetchResult;
      const maxAttempts = 2;
      const retryDelay = process.env.NODE_ENV === 'test' ? 0 : 3000;

      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        try {
          fetchResult = await git.fetch({
            fs,
            http: gitHttp,
            dir: repoPath,
            url: remoteUrl,
            ref: currentBranch,
            depth: 1,
            singleBranch: true,
            tags: false,
          });
          break;
        } catch (fetchErr) {
          if (attempt < maxAttempts) {
            this.logger.warn(
              `Attempt ${attempt} to fetch repo ${repoUrl} failed (${(fetchErr as Error)?.message || fetchErr}), retrying in ${retryDelay}ms...`,
            );
            if (retryDelay > 0) {
              await new Promise((resolve) => setTimeout(resolve, retryDelay));
            }
            await this.cleanStaleLocks(repoPath);
          } else {
            throw fetchErr;
          }
        }
      }

      this.logger.debug('Fetch result:', fetchResult, 'Current branch:', currentBranch);
      const targetSha = await git.resolveRef({
        fs,
        dir: repoPath,
        ref: remoteBranchRef,
      });
      this.logger.debug('Target SHA:', targetSha);
      await git.branch({
        fs,
        dir: repoPath,
        ref: currentBranch,
        object: targetSha,
        force: true,
      });
      await git.checkout({
        fs,
        dir: repoPath,
        ref: currentBranch,
        force: true,
      });

      this.logger.debug(`Pulled repo ${repoUrl} to ${repoPath}`);
      return { success: true, message: '' };
    } catch (err) {
      if (await this.filesystem.pathExists(repoPath)) {
        this.logger.warn(`Failed to pull repo ${repoUrl}; keeping existing repo at ${repoPath}`);
        return this.handleRepoError(err);
      }

      return this.cloneRepo(repoUrl, slug);
    }
  }

  /**
   * Given a repo id, delete it from the repos folder
   */
  public async deleteRepo(id: string) {
    try {
      const { dataDir } = this.configuration.get('directories');
      const repoPath = path.join(dataDir, 'repos', id);

      if (!(await this.filesystem.pathExists(repoPath))) {
        this.logger.info(`Repo ${id} does not exist`);
        return { success: false, message: `Repo ${id} does not exist` };
      }

      this.logger.info(`Deleting repo ${id} from ${repoPath}`);
      await this.filesystem.removeDirectory(repoPath);

      this.logger.info(`Deleted repo ${id} from ${repoPath}`);
      return { success: true, message: '' };
    } catch (err) {
      return this.handleRepoError(err);
    }
  }

  public async deleteAllRepos() {
    const { dataDir } = this.configuration.get('directories');
    const repos = await this.filesystem.listFiles(path.join(dataDir, 'repos'));

    for (const repo of repos) {
      await this.deleteRepo(repo);
    }

    return { success: true, message: '' };
  }
}
