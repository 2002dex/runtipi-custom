import { Body, Controller, Get, Param, Patch, Post, Put, UseGuards, HttpException, HttpStatus } from '@nestjs/common';
import { ApiResponse } from '@nestjs/swagger';
import { AuthGuard } from '@/modules/auth/auth.guard';
import { ConfigService as AppConfigService } from './config.service';
import { AppLifecycleService } from '@/modules/app-lifecycle/app-lifecycle.service';
import {
  InfoDto,
  AppStatusDto,
  SyncResponseDto,
  SetUserDto,
  EntriesDto,
  SelectedWriteDto,
  UsersListDto,
  OkPathDto,
  OkCountDto,
  OkOnlyDto,
  UsbListDto,
  UsbSelectDto,
  UsbOpDto,
  UsbAppSelectDto,
  UsbSelectedDto,
  InstalledAppsDto,
  TimeMachineConfigDto,
  TimeMachineStatusDto,
  SmbShareUpdateDto,
  SmbSharesConfigDto,
  SmbSharesStatusDto,
  Ipv6VerifyDto,
  DriveListDto,
  ZpoolCreateDto,
  ZpoolCreateStatusDto,
  ZpoolStatusDto,
  SetupStatusDto,
  SetupUpdateDto,
} from './dto/config.dto';

@Controller('config')
@UseGuards(AuthGuard)
export class ConfigController {
  constructor(
    private readonly cfg: AppConfigService,
    private readonly appLifecycle: AppLifecycleService,
  ) {}

  @Get('info')
  @ApiResponse({ type: InfoDto })
  async info(): Promise<InfoDto> {
    const internalIp = await this.cfg.getInternalIp();
    return InfoDto.parse({ internalIp }, { reportOnly: true });
  }

  @Post('verify-ipv6')
  @ApiResponse({ type: Ipv6VerifyDto })
  async verifyIpv6(): Promise<Ipv6VerifyDto> {
    const res = await this.cfg.verifyIpv6();
    return Ipv6VerifyDto.parse(res, { reportOnly: true });
  }

  @Get('jellyfin/status')
  @ApiResponse({ type: AppStatusDto })
  async jellyfinStatus(): Promise<AppStatusDto> {
    const res = await this.cfg.getJellyfinStatus();
    return AppStatusDto.parse(res, { reportOnly: true });
  }

  @Post('sync/jellyfin')
  @ApiResponse({ type: SyncResponseDto })
  async syncJellyfin(): Promise<SyncResponseDto> {
    const status = await this.cfg.getJellyfinStatus();
    if (!status.installed || !status.urn) {
      throw new HttpException('Jellyfin is not installed', HttpStatus.BAD_REQUEST);
    }

    // const { stderr } = await execAsync('bash /data/media/sync_jellyfin.sh');
    // Restart Jellyfin after sync
    await this.appLifecycle.restartApp({ appUrn: status.urn });

    return SyncResponseDto.parse({ success: true }, { reportOnly: true });
  }

  @Get('timemachine')
  @ApiResponse({ type: TimeMachineStatusDto })
  async getTimeMachineConfig(): Promise<TimeMachineStatusDto> {
    const res = await this.cfg.getTimeMachineConfig();
    return TimeMachineStatusDto.parse(res, { reportOnly: true });
  }

  @Put('timemachine')
  @ApiResponse({ type: TimeMachineStatusDto })
  async updateTimeMachineConfig(@Body() body: TimeMachineConfigDto): Promise<TimeMachineStatusDto> {
    const validatedBody = TimeMachineConfigDto.parse(body, { reportOnly: true });
    try {
      const res = await this.cfg.writeTimeMachineConfig(validatedBody);
      return TimeMachineStatusDto.parse(res, { reportOnly: true });
    } catch (e: any) {
      throw new HttpException(e?.message || 'Invalid Time Machine configuration', HttpStatus.BAD_REQUEST);
    }
  }

  @Get('smb-shares')
  @ApiResponse({ type: SmbSharesStatusDto })
  async getSmbSharesConfig(): Promise<SmbSharesStatusDto> {
    const res = await this.cfg.getSmbSharesConfig();
    return SmbSharesStatusDto.parse(res, { reportOnly: true });
  }

  @Put('smb-shares')
  @ApiResponse({ type: SmbSharesStatusDto })
  async updateSmbSharesConfig(@Body() body: SmbSharesConfigDto): Promise<SmbSharesStatusDto> {
    const validatedBody = SmbSharesConfigDto.parse(body, { reportOnly: true });
    try {
      const res = await this.cfg.writeSmbSharesConfig(validatedBody);
      return SmbSharesStatusDto.parse(res, { reportOnly: true });
    } catch (e: any) {
      throw new HttpException(e?.message || 'Invalid SMB shares configuration', HttpStatus.BAD_REQUEST);
    }
  }

  // ===== Duplicates endpoints (file-based state) =====
  @Get('nextcloud/users')
  @ApiResponse({ type: UsersListDto })
  async getNextcloudUsers(): Promise<UsersListDto> {
    const users = await this.cfg.listUsersFromState();
    return UsersListDto.parse({ users }, { reportOnly: true });
  }

  @Post('duplicates/set-user')
  @ApiResponse({ type: OkPathDto })
  async setUser(@Body() body: SetUserDto): Promise<OkPathDto> {
    const validatedBody = SetUserDto.parse(body, { reportOnly: true });
    if (!validatedBody?.username) throw new HttpException('username is required', HttpStatus.BAD_REQUEST);
    const res = await this.cfg.writeSelectedUserPath(validatedBody.username);
    return OkPathDto.parse(res, { reportOnly: true });
  }

  @Get('duplicates/rmlint')
  @ApiResponse({ type: EntriesDto })
  async getRmlintEntries(): Promise<EntriesDto> {
    const res = await this.cfg.readRmlintEntries();
    return EntriesDto.parse(res, { reportOnly: true });
  }

  @Post('duplicates/selected')
  @ApiResponse({ type: OkCountDto })
  async writeSelected(@Body() body: SelectedWriteDto): Promise<OkCountDto> {
    const validatedBody = SelectedWriteDto.parse(body, { reportOnly: true });
    const res = await this.cfg.writeSelectedOutput(validatedBody.selected ?? []);
    return OkCountDto.parse(res, { reportOnly: true });
  }

  @Post('duplicates/remove-all')
  @ApiResponse({ type: OkOnlyDto })
  async removeAll(): Promise<OkOnlyDto> {
    const res = await this.cfg.removeAllSelected();
    return OkOnlyDto.parse(res, { reportOnly: true });
  }

  // ===== External USB endpoints (file-based state) =====
  @Get('usb/installed-apps')
  @ApiResponse({ type: InstalledAppsDto })
  async getInstalledAppsForUsb(): Promise<InstalledAppsDto> {
    const res = await this.cfg.getInstalledAppsForUsb();
    return InstalledAppsDto.parse(res, { reportOnly: true });
  }

  @Post('usb/scan')
  @ApiResponse({ type: UsbListDto })
  async scanUsb(): Promise<UsbListDto> {
    const res = await this.cfg.scanUsbDevices();
    return UsbListDto.parse(res, { reportOnly: true });
  }

  @Get('usb/list')
  @ApiResponse({ type: UsbListDto })
  async getUsbList(): Promise<UsbListDto> {
    const res = await this.cfg.getScannedUsbDevices();
    return UsbListDto.parse(res, { reportOnly: true });
  }

  @Get('usb/scan')
  @ApiResponse({ type: UsbListDto })
  async getScannedUsb(): Promise<UsbListDto> {
    const res = await this.cfg.getScannedUsbDevices();
    return UsbListDto.parse(res, { reportOnly: true });
  }

  @Get('usb/selected')
  @ApiResponse({ type: UsbSelectedDto })
  async getSelectedUsb(): Promise<UsbSelectedDto> {
    const res = await this.cfg.getSelectedUsb();
    return UsbSelectedDto.parse(res, { reportOnly: true });
  }

  // Persist selection of a single USB device (no mount/unmount side effects).
  @Post('usb/select')
  @ApiResponse({ type: OkOnlyDto })
  async selectUsb(@Body() body: UsbSelectDto): Promise<OkOnlyDto> {
    const validatedBody = UsbSelectDto.parse(body, { reportOnly: true });
    if (!validatedBody?.device) throw new HttpException('device is required', HttpStatus.BAD_REQUEST);
    const res = await this.cfg.selectUsbDevice(validatedBody.device);
    return OkOnlyDto.parse(res, { reportOnly: true });
  }

  // Clear USB selection (used when user toggles the Select button off).
  @Post('usb/clear-selected')
  @ApiResponse({ type: OkOnlyDto })
  async clearSelectedUsb(): Promise<OkOnlyDto> {
    const res = await this.cfg.clearSelectedUsb();
    return OkOnlyDto.parse(res, { reportOnly: true });
  }

  // Persist the app choice for mounting the selected USB.
  @Post('usb/app')
  @ApiResponse({ type: OkOnlyDto })
  async setUsbApp(@Body() body: UsbAppSelectDto): Promise<OkOnlyDto> {
    const validatedBody = UsbAppSelectDto.parse(body, { reportOnly: true });
    if (!validatedBody?.app) throw new HttpException('app is required', HttpStatus.BAD_REQUEST);
    const res = await this.cfg.setSelectedUsbApp(validatedBody.app);
    if (!res.ok) {
      throw new HttpException(res.error || 'Invalid app', HttpStatus.BAD_REQUEST);
    }
    return OkOnlyDto.parse({ ok: true }, { reportOnly: true });
  }

  @Post('usb/mount')
  @ApiResponse({ type: UsbOpDto })
  async mountUsb(@Body() body: UsbSelectDto): Promise<UsbOpDto> {
    const validatedBody = UsbSelectDto.parse(body, { reportOnly: true });
    if (!validatedBody?.device) throw new HttpException('device is required', HttpStatus.BAD_REQUEST);
    const res = await this.cfg.mountUsbDevice(validatedBody.device);
    return UsbOpDto.parse(res, { reportOnly: true });
  }

  @Post('usb/mount-backup')
  @ApiResponse({ type: UsbOpDto })
  async mountBackupUsb(@Body() body: UsbSelectDto): Promise<UsbOpDto> {
    const validatedBody = UsbSelectDto.parse(body, { reportOnly: true });
    if (!validatedBody?.device) throw new HttpException('device is required', HttpStatus.BAD_REQUEST);
    const res = await this.cfg.mountBackupUsbDevice(validatedBody.device);
    return UsbOpDto.parse(res, { reportOnly: true });
  }

  @Post('usb/copy')
  @ApiResponse({ type: UsbOpDto })
  async copyUsb(): Promise<UsbOpDto> {
    const res = await this.cfg.startUsbCopy();
    return UsbOpDto.parse(res, { reportOnly: true });
  }

  @Post('usb/copy-stop')
  @ApiResponse({ type: UsbOpDto })
  async copyStopUsb(): Promise<UsbOpDto> {
    const res = await this.cfg.stopUsbCopy();
    return UsbOpDto.parse(res, { reportOnly: true });
  }

  @Get('usb/copy-status')
  async getCopyStatus(): Promise<any> {
    return this.cfg.getUsbCopyStatus();
  }

  @Post('usb/unmount')
  @ApiResponse({ type: UsbOpDto })
  async unmountUsb(@Body() body: UsbSelectDto): Promise<UsbOpDto> {
    const validatedBody = UsbSelectDto.parse(body, { reportOnly: true });
    if (!validatedBody?.device) throw new HttpException('device is required', HttpStatus.BAD_REQUEST);
    const res = await this.cfg.unmountUsbDevice(validatedBody.device);
    return UsbOpDto.parse(res, { reportOnly: true });
  }

  // ===== Drive Setup & ZFS Pool endpoints =====
  @Post('drives/scan')
  @ApiResponse({ type: DriveListDto })
  async scanDrives(): Promise<DriveListDto> {
    const res = await this.cfg.scanDrives();
    return DriveListDto.parse(res, { reportOnly: true });
  }

  @Get('drives/list')
  @ApiResponse({ type: DriveListDto })
  async getDrivesList(): Promise<DriveListDto> {
    const res = await this.cfg.getScannedDrives();
    return DriveListDto.parse(res, { reportOnly: true });
  }

  @Post('zpool/create')
  @ApiResponse({ type: ZpoolCreateStatusDto })
  async createZpool(@Body() body: ZpoolCreateDto): Promise<ZpoolCreateStatusDto> {
    const validatedBody = ZpoolCreateDto.parse(body, { reportOnly: true });
    try {
      const res = await this.cfg.createZpool(validatedBody);
      if (!res.ok) {
        throw new HttpException(res.error || 'Failed to create ZFS pool', HttpStatus.BAD_REQUEST);
      }
      return ZpoolCreateStatusDto.parse(res, { reportOnly: true });
    } catch (e: any) {
      if (e instanceof HttpException) throw e;
      throw new HttpException(e?.message || 'Failed to create ZFS pool', HttpStatus.BAD_REQUEST);
    }
  }

  @Get('zpool/status')
  @ApiResponse({ type: ZpoolStatusDto })
  async getZpoolStatus(): Promise<ZpoolStatusDto> {
    const res = await this.cfg.getZpoolStatus();
    return ZpoolStatusDto.parse(res, { reportOnly: true });
  }

  // ===== Setup Mode endpoints =====
  @Get('setup')
  @ApiResponse({ type: SetupStatusDto })
  async getSetupStatus(): Promise<SetupStatusDto> {
    const res = await this.cfg.getSetupStatus();
    return SetupStatusDto.parse(res, { reportOnly: true });
  }

  @Post('setup')
  @ApiResponse({ type: SetupStatusDto })
  async triggerSetup(@Body() body?: SetupUpdateDto): Promise<SetupStatusDto> {
    const validatedBody = body ? SetupUpdateDto.parse(body, { reportOnly: true }) : undefined;
    const res = await this.cfg.triggerSetup(validatedBody?.setup);
    return SetupStatusDto.parse(res, { reportOnly: true });
  }
}

@Controller('shares')
@UseGuards(AuthGuard)
export class SmbSharesController {
  constructor(private readonly cfg: AppConfigService) {}

  @Patch(':id')
  @ApiResponse({ type: SmbSharesStatusDto })
  async updateSmbShare(@Param('id') id: string, @Body() body: SmbShareUpdateDto): Promise<SmbSharesStatusDto> {
    if (body && Object.prototype.hasOwnProperty.call(body, 'id')) {
      throw new HttpException('Share id is immutable and must be provided in the route', HttpStatus.BAD_REQUEST);
    }

    const validatedBody = SmbShareUpdateDto.parse(body, { reportOnly: true });
    try {
      const res = await this.cfg.updateSmbShare(id, validatedBody);
      return SmbSharesStatusDto.parse(res, { reportOnly: true });
    } catch (e: any) {
      const status = String(e?.message || '').includes('not found') ? HttpStatus.NOT_FOUND : HttpStatus.BAD_REQUEST;
      throw new HttpException(e?.message || 'Invalid SMB share update', status);
    }
  }
}
