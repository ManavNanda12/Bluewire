import { Injectable } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';

export interface AudioDevice {
  deviceId: string;
  label: string;
  kind: 'audioinput' | 'audiooutput';
  groupId: string;
  isDefault?: boolean;
  isBluetoothDevice?: boolean;
  source?: string;
}

export interface BluetoothAudioDevice {
  id: string;
  name: string;
  address?: string;
  connected: boolean;
  paired: boolean;
  audioProfile?: string;
}

@Injectable({
  providedIn: 'root'
})
export class AudioBluetoothService {
  private ipcRenderer = (window as any).require ? (window as any).require('electron').ipcRenderer : null;
  
  private audioDevicesSubject = new BehaviorSubject<AudioDevice[]>([]);
  private bluetoothDevicesSubject = new BehaviorSubject<BluetoothAudioDevice[]>([]);
  private currentDeviceSubject = new BehaviorSubject<AudioDevice | null>(null);
  private volumeSubject = new BehaviorSubject<number>(50);
  
  public audioDevices$ = this.audioDevicesSubject.asObservable();
  public bluetoothDevices$ = this.bluetoothDevicesSubject.asObservable();
  public currentDevice$ = this.currentDeviceSubject.asObservable();
  public volume$ = this.volumeSubject.asObservable();
  
  private permissionGranted = false;
  private audioContext: AudioContext | null = null;

  constructor() {
    this.initializeService();
  }

  private async initializeService(): Promise<void> {
    if (typeof navigator !== 'undefined' && navigator.mediaDevices) {
      await this.refreshAudioDevices();
      await this.getCurrentVolume();
    }
  }

  // FIXED: Enhanced permission request with proper error handling
  private async requestPermissions(): Promise<boolean> {
    if (this.permissionGranted) return true;

    try {
      console.log('Requesting audio permissions...');
      
      // Try audio-only first (most reliable)
      const stream = await navigator.mediaDevices.getUserMedia({ 
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false
        }
      });
      
      // Keep stream alive briefly to register permission
      await new Promise(resolve => setTimeout(resolve, 1000));
      
      // Clean up properly
      stream.getTracks().forEach(track => {
        console.log(`Stopping track: ${track.kind} - ${track.label}`);
        track.stop();
      });
      
      // Wait for browser to update device list
      await new Promise(resolve => setTimeout(resolve, 500));
      
      this.permissionGranted = true;
      console.log('Audio permissions granted successfully');
      return true;
    } catch (error) {
      console.error('Audio permission denied:', error);
      return false;
    }
  }

  // FIXED: Simplified device enumeration with retry logic
  async refreshAudioDevices(): Promise<AudioDevice[]> {
    try {
      let devices: AudioDevice[] = [];
      
      // Method 1: Get web devices with retry
      console.log('Getting web devices...');
      const webDevices = await this.getWebDevicesWithRetry();
      devices.push(...webDevices);
      console.log(`Web devices found: ${webDevices.length}`);
      
      // Method 2: Get system devices via Electron (if available)
      if (this.ipcRenderer) {
        try {
          console.log('Getting system devices...');
          const systemDevices = await this.ipcRenderer.invoke('get-system-audio-devices');
          if (systemDevices && Array.isArray(systemDevices)) {
            devices.push(...systemDevices);
            console.log(`System devices found: ${systemDevices.length}`);
          }
        } catch (error) {
          console.warn('System device enumeration failed:', error);
        }
      }
      
      // Deduplicate devices
      const finalDevices = this.deduplicateDevices(devices);
      console.log(`FINAL DEVICE COUNT: ${finalDevices.length}`);
      
      this.audioDevicesSubject.next(finalDevices);
      return finalDevices;
    } catch (error) {
      console.error('Error enumerating audio devices:', error);
      return [];
    }
  }

  // FIXED: Web device enumeration with proper retry logic
  private async getWebDevicesWithRetry(maxRetries = 3): Promise<AudioDevice[]> {
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        console.log(`Web device enumeration attempt ${attempt}/${maxRetries}`);
        
        const devices = await navigator.mediaDevices.enumerateDevices();
        const audioDevices = devices.filter(device => 
          device.kind === 'audiooutput' || device.kind === 'audioinput'
        );
        
        console.log(`Attempt ${attempt}: Found ${audioDevices.length} audio devices`);
        console.log(`Labeled devices: ${audioDevices.filter(d => d.label && d.label !== '').length}`);
        
        // If we have labeled devices or this is the last attempt, return what we have
        if (audioDevices.some(d => d.label && d.label !== '') || attempt === maxRetries) {
          return audioDevices.map(device => ({
            deviceId: device.deviceId,
            label: device.label || `${device.kind} ${device.deviceId.substring(0, 8)}`,
            kind: device.kind as 'audioinput' | 'audiooutput',
            groupId: device.groupId || '',
            isBluetoothDevice: this.isBluetoothDevice(device.label),
            source: 'WebAPI'
          }));
        }
        
        // If we only got default devices, wait and try again
        console.log(`Only got ${audioDevices.length} devices, retrying in 1 second...`);
        await new Promise(resolve => setTimeout(resolve, 1000));
        
      } catch (error) {
        console.error(`Web device enumeration attempt ${attempt} failed:`, error);
        if (attempt === maxRetries) return [];
        await new Promise(resolve => setTimeout(resolve, 500));
      }
    }
    return [];
  }

  // FIXED: Force refresh with comprehensive permissions
  async forceRefreshWithPermissions(): Promise<AudioDevice[]> {
    try {
      console.log('Starting comprehensive device detection...');
      
      // Step 1: Request permissions
      const permissionGranted = await this.requestPermissions();
      if (!permissionGranted) {
        console.warn('Permissions not granted, limited device visibility expected');
      }
      
      // Step 2: Wait for permission to take effect
      console.log('Waiting for permissions to take effect...');
      await new Promise(resolve => setTimeout(resolve, 2000));
      
      // Step 3: Refresh devices
      const devices = await this.refreshAudioDevices();
      console.log(`Final result: ${devices.length} devices detected`);
      
      return devices;
    } catch (error) {
      console.error('Error in force refresh:', error);
      return await this.refreshAudioDevices(); // Fallback to basic refresh
    }
  }

  // FIXED: Improved device deduplication
  private deduplicateDevices(devices: AudioDevice[]): AudioDevice[] {
    const deviceMap = new Map<string, AudioDevice>();
    
    devices.forEach(device => {
      const key = `${device.label}-${device.kind}`;
      const existing = deviceMap.get(key);
      
      if (!existing) {
        deviceMap.set(key, device);
      } else {
        // Merge device info, prefer more complete information
        existing.isDefault = existing.isDefault || device.isDefault;
        existing.isBluetoothDevice = existing.isBluetoothDevice || device.isBluetoothDevice;
        existing.source = existing.source + ',' + device.source;
      }
    });
    
    return Array.from(deviceMap.values()).sort((a, b) => {
      // Default devices first
      if (a.isDefault && !b.isDefault) return -1;
      if (!a.isDefault && b.isDefault) return 1;
      // Then by type
      if (a.kind !== b.kind) return a.kind.localeCompare(b.kind);
      // Then by name
      return a.label.localeCompare(b.label);
    });
  }

  private isBluetoothDevice(label: string): boolean {
    if (!label || typeof label !== 'string') return false;
    
    const bluetoothKeywords = [
      'bluetooth', 'bt', 'airpods', 'headset', 'wireless', 'buds', 'pods',
      'sony', 'bose', 'beats', 'jabra', 'plantronics', 'sennheiser'
    ];
    
    const normalizedLabel = label.toLowerCase();
    return bluetoothKeywords.some(keyword => normalizedLabel.includes(keyword.toLowerCase()));
  }

  // FIXED: Audio device testing with setSinkId fallback
  async setAudioOutputDevice(deviceId: string): Promise<boolean> {
    try {
      // Method 1: Try setSinkId if supported
      const testAudio = new Audio();
      if ('setSinkId' in testAudio && typeof (testAudio as any).setSinkId === 'function') {
        await (testAudio as any).setSinkId(deviceId);
        console.log('setSinkId method successful');
      } else {
        console.warn('setSinkId not supported, using system-level setting');
        
        // Method 2: Use system-level setting via Electron
        if (this.ipcRenderer) {
          const result = await this.ipcRenderer.invoke('set-default-audio-device', deviceId);
          if (!result.success) {
            console.error('System-level device setting failed:', result);
            return false;
          }
        } else {
          console.warn('Cannot set default device - setSinkId not supported and not in Electron');
          return false;
        }
      }
      
      // Update current device
      const device = this.audioDevicesSubject.value.find(d => d.deviceId === deviceId);
      if (device) {
        this.currentDeviceSubject.next(device);
      }
      
      return true;
    } catch (error) {
      console.error('Error setting audio output device:', error);
      return false;
    }
  }

  // FIXED: Audio testing with proper fallbacks
  async testWithHTMLAudio(deviceId: string): Promise<boolean> {
    try {
      // Create audio context for generating test tone
      if (!this.audioContext) {
        this.audioContext = new (window.AudioContext || (window as any).webkitAudioContext)();
      }
      
      // Create a simple test tone
      const duration = 0.5;
      const frequency = 440; // A4 note
      const sampleRate = this.audioContext.sampleRate;
      const buffer = this.audioContext.createBuffer(1, duration * sampleRate, sampleRate);
      const data = buffer.getChannelData(0);
      
      // Generate sine wave
      for (let i = 0; i < buffer.length; i++) {
        data[i] = Math.sin(2 * Math.PI * frequency * i / sampleRate) * 0.1;
      }
      
      // Convert to WAV and create audio element
      const arrayBuffer = this.audioBufferToWav(buffer);
      const blob = new Blob([arrayBuffer], { type: 'audio/wav' });
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      
      // Try to set the output device if supported
      if ('setSinkId' in audio && typeof (audio as any).setSinkId === 'function') {
        try {
          await (audio as any).setSinkId(deviceId);
          console.log('Audio test using specific device:', deviceId);
        } catch (sinkError) {
          console.warn('Could not set sink device, using default:', sinkError);
        }
      } else {
        console.warn('setSinkId not supported, testing with default output');
      }
      
      audio.volume = 0.1;
      
      // Play the test audio
      await audio.play();
      
      // Stop after duration
      setTimeout(() => {
        audio.pause();
        audio.currentTime = 0;
        URL.revokeObjectURL(url);
      }, duration * 1000);
      
      return true;
    } catch (error) {
      console.error('Error with HTML audio test:', error);
      return false;
    }
  }

  // FIXED: Audio buffer to WAV conversion
  private audioBufferToWav(buffer: AudioBuffer): ArrayBuffer {
    const numOfChannels = buffer.numberOfChannels;
    const sampleRate = buffer.sampleRate;
    const format = 1; // PCM
    const bitDepth = 16;
    
    const bytesPerSample = bitDepth / 8;
    const blockAlign = numOfChannels * bytesPerSample;
    const length = buffer.length;
    const arrayBuffer = new ArrayBuffer(44 + length * numOfChannels * bytesPerSample);
    const view = new DataView(arrayBuffer);
    
    // WAV header
    const writeString = (view: DataView, offset: number, string: string) => {
      for (let i = 0; i < string.length; i++) {
        view.setUint8(offset + i, string.charCodeAt(i));
      }
    };
    
    writeString(view, 0, 'RIFF');
    view.setUint32(4, 36 + length * numOfChannels * bytesPerSample, true);
    writeString(view, 8, 'WAVE');
    writeString(view, 12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, format, true);
    view.setUint16(22, numOfChannels, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * blockAlign, true);
    view.setUint16(32, blockAlign, true);
    view.setUint16(34, bitDepth, true);
    writeString(view, 36, 'data');
    view.setUint32(40, length * numOfChannels * bytesPerSample, true);
    
    // PCM data
    let offset = 44;
    for (let i = 0; i < length; i++) {
      for (let channel = 0; channel < numOfChannels; channel++) {
        const sample = Math.max(-1, Math.min(1, buffer.getChannelData(channel)[i]));
        view.setInt16(offset, sample * 0x7FFF, true);
        offset += 2;
      }
    }
    
    return arrayBuffer;
  }

  // Volume and Bluetooth methods remain the same but with better error handling
  async getCurrentVolume(): Promise<number> {
    if (!this.ipcRenderer) return 50;
    
    try {
      const volume = await this.ipcRenderer.invoke('get-volume');
      this.volumeSubject.next(volume);
      return volume;
    } catch (error) {
      console.error('Error getting volume:', error);
      return 50;
    }
  }

  async setVolume(volume: number): Promise<boolean> {
    if (!this.ipcRenderer) return false;
    
    try {
      const success = await this.ipcRenderer.invoke('set-volume', volume);
      if (success) {
        this.volumeSubject.next(volume);
      }
      return success;
    } catch (error) {
      console.error('Error setting volume:', error);
      return false;
    }
  }

  async getBluetoothAudioDevices(): Promise<BluetoothAudioDevice[]> {
    if (!this.ipcRenderer) return [];
    
    try {
      const devices = await this.ipcRenderer.invoke('get-bluetooth-audio-devices');
      this.bluetoothDevicesSubject.next(devices);
      return devices;
    } catch (error) {
      console.error('Error getting Bluetooth audio devices:', error);
      return [];
    }
  }

  async connectBluetoothAudio(deviceAddress: string): Promise<boolean> {
    if (!this.ipcRenderer) return false;
    
    try {
      const result = await this.ipcRenderer.invoke('connect-bluetooth-audio', deviceAddress);
      if (result.success) {
        await this.refreshAudioDevices();
        await this.getBluetoothAudioDevices();
      }
      return result.success;
    } catch (error) {
      console.error('Error connecting Bluetooth audio:', error);
      return false;
    }
  }

  async disconnectBluetoothAudio(deviceAddress: string): Promise<boolean> {
    if (!this.ipcRenderer) return false;
    
    try {
      const result = await this.ipcRenderer.invoke('disconnect-bluetooth-audio', deviceAddress);
      if (result.success) {
        await this.refreshAudioDevices();
        await this.getBluetoothAudioDevices();
      }
      return result.success;
    } catch (error) {
      console.error('Error disconnecting Bluetooth audio:', error);
      return false;
    }
  }
}
