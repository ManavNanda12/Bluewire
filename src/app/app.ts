import { CommonModule } from '@angular/common';
import { Component, OnDestroy, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ToastrService } from 'ngx-toastr';
import { Subscription } from 'rxjs';
import { AudioBluetoothService, AudioDevice, BluetoothAudioDevice } from './services/audio-bluetooth.service';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './app.html',
  styleUrl: './app.css'
})
export class App implements OnInit, OnDestroy {
  audioDevices: AudioDevice[] = [];
  bluetoothDevices: BluetoothAudioDevice[] = [];
  currentVolume: number = 50;
  isScanning: boolean = false;
  isRefreshing: boolean = false;
  permissionRequested: boolean = false;
  
  deviceStats = {
    total: 0,
    bluetooth: 0,
    input: 0,
    output: 0
  };
  
  private subscriptions: Subscription[] = [];

  constructor(
    private audioService: AudioBluetoothService,
    private toastr: ToastrService
  ) {}

  ngOnInit(): void {
    // Subscribe to service observables
    this.subscriptions.push(
      this.audioService.audioDevices$.subscribe(devices => {
        this.audioDevices = devices;
        this.updateDeviceStats();
        console.log('Audio devices updated:', this.audioDevices);
      }),
      
      this.audioService.bluetoothDevices$.subscribe(devices => {
        this.bluetoothDevices = devices;
        console.log('Bluetooth devices updated:', this.bluetoothDevices);
      }),
      
      this.audioService.volume$.subscribe(volume => {
        this.currentVolume = volume;
      })
    );

    // Initial data load
    this.initializeDevices();
  }

  ngOnDestroy(): void {
    this.subscriptions.forEach(sub => sub.unsubscribe());
  }

  // FIXED: Simplified initialization
  async initializeDevices(): Promise<void> {
    try {
      this.toastr.info('Initializing audio system...');
      
      // Basic refresh first
      await this.refreshDevices();
      
      // Check if we need permissions for better detection
      if (this.audioDevices.length <= 6 && !this.permissionRequested) {
        this.toastr.info('Limited devices found. Click "Request Full Access" for comprehensive detection.');
      } else if (this.audioDevices.length > 6) {
        this.toastr.success(`Great! Found ${this.audioDevices.length} devices`);
      }
      
      // Always try Bluetooth scan
      await this.scanBluetoothDevices();
      
    } catch (error) {
      this.toastr.error('Failed to initialize audio system');
      console.error('Initialization error:', error);
    }
  }

  private updateDeviceStats(): void {
    this.deviceStats = {
      total: this.audioDevices.length,
      bluetooth: this.audioDevices.filter(d => d.isBluetoothDevice).length,
      input: this.audioDevices.filter(d => d.kind === 'audioinput').length,
      output: this.audioDevices.filter(d => d.kind === 'audiooutput').length
    };
  }

  // FIXED: Simplified refresh
  async refreshDevices(): Promise<void> {
    if (this.isRefreshing) return;
    
    try {
      this.isRefreshing = true;
      console.log('Starting device refresh...');
      
      await this.audioService.refreshAudioDevices();
      
      const deviceCount = this.audioDevices.length;
      const bluetoothCount = this.audioDevices.filter(d => d.isBluetoothDevice).length;
      
      console.log(`Refresh complete: ${deviceCount} total, ${bluetoothCount} Bluetooth`);
      
      if (deviceCount > 6) {
        this.toastr.success(`Found ${deviceCount} devices (${bluetoothCount} Bluetooth)`, 'Devices Refreshed');
      } else {
        this.toastr.warning(`Only ${deviceCount} devices found - may need full access for more`, 'Limited Detection');
      }
      
    } catch (error) {
      this.toastr.error('Failed to refresh devices');
      console.error('Refresh error:', error);
    } finally {
      this.isRefreshing = false;
    }
  }

  // FIXED: Enhanced permission request
  async requestFullAccess(): Promise<void> {
    if (this.permissionRequested) {
      this.toastr.info('Full access already requested. Refreshing devices...');
      await this.refreshDevices();
      return;
    }

    try {
      this.permissionRequested = true;
      this.toastr.info('Requesting comprehensive device access...', 'Please wait', { timeOut: 5000 });
      
      // Use enhanced service method
      const devices = await this.audioService.forceRefreshWithPermissions();
      
      const totalDevices = devices.length;
      const bluetoothCount = devices.filter(d => d.isBluetoothDevice).length;
      
      if (totalDevices > 6) {
        this.toastr.success(`Success! Found ${totalDevices} devices (${bluetoothCount} Bluetooth)`, 'Full Access Enabled', { timeOut: 4000 });
      } else {
        this.toastr.warning(`Permission granted, but only ${totalDevices} devices found. Check system drivers.`, 'Limited Results', { timeOut: 6000 });
      }
      
    } catch (error) {
      this.toastr.error('Failed to get comprehensive device access');
      console.error('Full access error:', error);
    }
  }

  // FIXED: Enhanced Bluetooth scanning
  async scanBluetoothDevices(): Promise<void> {
    if (this.isScanning) return;
    
    try {
      this.isScanning = true;
      this.toastr.info('Scanning for Bluetooth audio devices...');
      
      const devices = await this.audioService.getBluetoothAudioDevices();
      
      if (devices.length > 0) {
        this.toastr.success(`Found ${devices.length} Bluetooth audio devices`);
      } else {
        this.toastr.warning('No Bluetooth audio devices found - ensure devices are paired');
      }
      
    } catch (error) {
      this.toastr.error('Failed to scan Bluetooth devices');
      console.error('Bluetooth scan error:', error);
    } finally {
      this.isScanning = false;
    }
  }

  // FIXED: Device testing with better feedback
  async testDevice(device: AudioDevice): Promise<void> {
    try {
      this.toastr.info(`Testing ${device.label}...`);
      
      const success = await this.audioService.testWithHTMLAudio(device.deviceId);
      
      if (success) {
        this.toastr.success(`Test audio played on ${device.label}`, 'Audio Test', { timeOut: 2000 });
      } else {
        this.toastr.error('Failed to test device - device may not support audio output');
      }
      
    } catch (error) {
      this.toastr.error('Error testing device');
      console.error('Test device error:', error);
    }
  }

  // FIXED: Set default device with better feedback
  async setAsDefault(device: AudioDevice): Promise<void> {
    try {
      this.toastr.info(`Setting ${device.label} as default...`);
      
      const success = await this.audioService.setAudioOutputDevice(device.deviceId);
      
      if (success) {
        this.toastr.success(`${device.label} is now the default device`);
        // Refresh to update default status
        setTimeout(() => this.refreshDevices(), 1000);
      } else {
        this.toastr.error('Failed to set as default device');
      }
      
    } catch (error) {
      this.toastr.error('Error setting default device');
      console.error('Set default error:', error);
    }
  }

  // Volume control
  async onVolumeChange(event: any): Promise<void> {
    const volume = Math.max(0, Math.min(100, parseInt(event.target.value)));
    
    try {
      await this.audioService.setVolume(volume);
    } catch (error) {
      this.toastr.error('Failed to set volume');
      console.error('Volume control error:', error);
    }
  }

  // Bluetooth connection methods
  async connectBluetoothDevice(device: BluetoothAudioDevice): Promise<void> {
    try {
      this.toastr.info(`Connecting to ${device.name}...`);
      
      const success = await this.audioService.connectBluetoothAudio(device.id);
      
      if (success) {
        this.toastr.success(`Connected to ${device.name}`, 'Bluetooth Connected');
        await Promise.all([
          this.scanBluetoothDevices(),
          this.refreshDevices()
        ]);
      } else {
        this.toastr.error('Failed to connect - ensure device is in pairing mode');
      }
      
    } catch (error) {
      this.toastr.error('Error connecting to device');
      console.error('Bluetooth connect error:', error);
    }
  }

  async disconnectBluetoothDevice(device: BluetoothAudioDevice): Promise<void> {
    try {
      this.toastr.info(`Disconnecting from ${device.name}...`);
      
      const success = await this.audioService.disconnectBluetoothAudio(device.id);
      
      if (success) {
        this.toastr.success(`Disconnected from ${device.name}`, 'Bluetooth Disconnected');
      } else {
        this.toastr.warning(`Attempted to disconnect from ${device.name}`);
      }
      
      await Promise.all([
        this.scanBluetoothDevices(),
        this.refreshDevices()
      ]);
      
    } catch (error) {
      this.toastr.error('Error disconnecting device');
      console.error('Bluetooth disconnect error:', error);
    }
  }

  // Utility methods
  getDeviceIcon(device: AudioDevice): string {
    if (device.isBluetoothDevice) {
      return device.kind === 'audioinput' ? '🎤' : '🔊';
    } else {
      return device.kind === 'audioinput' ? '🎙️' : '🔈';
    }
  }

  getDeviceTypeDisplay(device: AudioDevice): string {
    const type = device.kind === 'audioinput' ? 'Input' : 'Output';
    const connection = device.isBluetoothDevice ? 'Bluetooth' : 'Wired';
    return `${type} (${connection})`;
  }

  get inputDevices(): AudioDevice[] {
    return this.audioDevices.filter(d => d.kind === 'audioinput');
  }

  get outputDevices(): AudioDevice[] {
    return this.audioDevices.filter(d => d.kind === 'audiooutput');
  }

  get bluetoothOutputDevices(): AudioDevice[] {
    return this.audioDevices.filter(d => d.kind === 'audiooutput' && d.isBluetoothDevice);
  }

  get permissionStatusText(): string {
    if (!this.permissionRequested) {
      return `Found ${this.audioDevices.length} devices. Click "Request Full Access" for comprehensive detection.`;
    }
    
    const total = this.audioDevices.length;
    const bluetooth = this.audioDevices.filter(d => d.isBluetoothDevice).length;
    return `Full access enabled - ${total} total devices (${bluetooth} Bluetooth)`;
  }
}
