import { CommonModule } from '@angular/common';
import { Component } from '@angular/core';
import { ToastrService } from 'ngx-toastr';

declare global {
  interface Window {
    require: any;
  }
}
const ipcRenderer = window.require ? window.require('electron').ipcRenderer : null;


@Component({
  selector: 'app-root',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './app.html',
  styleUrl: './app.css'
})
export class App {
  devices: any[] = [];

  constructor(private toastr: ToastrService) {}

  async scanDevices() {
    if (!ipcRenderer) {
      console.error('Electron ipcRenderer not available');
      return;
    }

    try {
      const devices = await ipcRenderer.invoke('scan-bluetooth');
      console.log('Found devices:', devices);
      this.devices = devices; // store to display in template
    } catch (err:any) {
      console.error('Error scanning devices', err);
      this.toastr.error(err.message);
    }
  }

  async connectDevice(deviceId: string) {
    if (!ipcRenderer) return;
  
    try {
      const device = await ipcRenderer.invoke('connect-bluetooth', deviceId);
      console.log('Connected to device:', device);
      this.toastr.success(`Connected to ${device.name}`);
    } catch (err:any) {
      console.error('Connection error', err);
      this.toastr.error(err.message);
    }
  }
  
  async disconnectDevice() {
    if (!ipcRenderer) return;
  
    try {
      const res = await ipcRenderer.invoke('disconnect-bluetooth');
      if (res.success) {
        this.toastr.success('Disconnected successfully');
      } else {
        this.toastr.info(res.message);
      }
    } catch (err:any) {
      console.error('Disconnect error', err);
      this.toastr.error(err.message);
    }
  }

}
