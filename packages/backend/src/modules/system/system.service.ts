import { execSync } from 'node:child_process';
import { ConfigurationService } from '@/core/config/configuration.service';
import { FilesystemService } from '@/core/filesystem/filesystem.service';
import { Injectable } from '@nestjs/common';
import si from 'systeminformation';
import { HostMemoryService } from './host-memory.service';
import path from 'node:path';

@Injectable()
export class SystemService {
  constructor(
    private readonly config: ConfigurationService,
    private readonly filesystem: FilesystemService,
    private readonly hostMemory: HostMemoryService,
  ) {}

  public async getSystemLoad() {
    const [{ currentLoad }, memory, [disk0]] = await Promise.all([si.currentLoad(), this.hostMemory.getMemory(), si.fsSize()]);

    const disk = disk0 ?? { available: 0, size: 0 };
    const diskFree = Math.round(disk.available / 1024 / 1024 / 1024);
    const diskSize = Math.round(disk.size / 1024 / 1024 / 1024);
    const diskUsed = diskSize - diskFree;
    const percentUsed = Math.round((diskUsed / diskSize) * 100);

    const memoryTotal = Math.round(memory.total / 1024 / 1024 / 1024);
    // Computed from bytes, rounding to GB first made low usage show as 0%
    const percentUsedMemory = memory.total > 0 ? Math.round((memory.used / memory.total) * 1000) / 10 : 0;

    return {
      diskUsed: diskUsed || 0,
      diskSize: diskSize || 0,
      percentUsed: percentUsed || 0,
      cpuLoad: currentLoad || 0,
      memoryTotal: memoryTotal || 0,
      percentUsedMemory: percentUsedMemory || 0,
      memorySource: memory.source,
    };
  }

  public async getLocalCertificate() {
    const { dataDir } = this.config.get('directories');
    const filePath = `${dataDir}/traefik/tls/ca.pem`;

    if (await this.filesystem.isFile(filePath)) {
      const file = await this.filesystem.readTextFile(filePath);
      return file;
    }
  }
  
  public async restartSmritimegh() {
    try {
      // Resolve state directory from configured dataDir (defaults to /data)
      const { dataDir } = this.config.get('directories');
      const stateDir = `${dataDir}/state`;
      const commandFilePath = `${stateDir}/command.txt`;

      const ok = await this.filesystem.writeTextFile(commandFilePath, 'restart');

      if (!ok) {
        this.logger.error(`Failed to write restart command to ${commandFilePath}`);
        return {
          success: false,
          message: 'Failed to queue restart command',
        };
      }

      this.logger.info(`Wrote restart command to ${commandFilePath}`);
      return {
        success: true,
        message: 'Restart command written to state file',
      };
    } catch (error) {
      this.logger.error(`Unexpected error while writing restart command: ${error}`);
      return {
        success: false,
        message: `Unexpected error while writing restart command: ${error}`,
      };
    }
  }

  public async updateSmritimegh() {
    try {
      // Resolve state directory from configured dataDir (defaults to /data)
      const { dataDir } = this.config.get('directories');
      const stateDir = `${dataDir}/state`;
      const commandFilePath = `${stateDir}/command.txt`;

      const ok = await this.filesystem.writeTextFile(commandFilePath, 'update');

      if (!ok) {
        this.logger.error(`Failed to write restart command to ${commandFilePath}`);
        return {
          success: false,
          message: 'Failed to queue restart command',
        };
      }

      this.logger.info(`Wrote restart command to ${commandFilePath}`);
      return {
        success: true,
        message: 'Restart command written to state file',
      };
    } catch (error) {
      this.logger.error(`Unexpected error while writing restart command: ${error}`);
      return {
        success: false,
        message: `Unexpected error while writing restart command: ${error}`,
      };
    }
  }
}
