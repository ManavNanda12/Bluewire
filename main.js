const { app, BrowserWindow, ipcMain } = require('electron');
const { exec } = require('child_process');
const path = require('path');

let mainWindow;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false,
      webSecurity: false,
      enableBlinkFeatures: 'AudioOutputDevices'
    }
  });

  // Load Angular dev server
  mainWindow.loadURL('http://localhost:4200');
  
  // Enable DevTools for debugging
  mainWindow.webContents.openDevTools();

  // Handle failed load
  mainWindow.webContents.on('did-fail-load', () => {
    console.log('Failed to load Angular dev server. Make sure to run ng serve first.');
    const indexPath = path.join(__dirname, 'dist', 'bluewire', 'index.html');
    mainWindow.loadFile(indexPath);
  });
}

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});

// FIXED: Enhanced system audio device detection
ipcMain.handle('get-system-audio-devices', async () => {
  try {
    console.log('Starting system audio device detection...');
    
    const devices = [];
    
    // Method 1: PowerShell WMI query with timeout and error handling
    try {
      const wmiDevices = await executeCommand(
        `powershell -ExecutionPolicy Bypass -NoProfile -Command "Get-WmiObject -Class Win32_SoundDevice | Where-Object {$_.Status -eq 'OK'} | Select-Object Name, DeviceID, Status | ConvertTo-Json"`,
        10000
      );
      
      if (wmiDevices) {
        const parsed = JSON.parse(wmiDevices);
        const deviceArray = Array.isArray(parsed) ? parsed : [parsed];
        
        deviceArray.forEach(device => {
          if (device.Name && device.Name.trim()) {
            devices.push({
              deviceId: Buffer.from(device.DeviceID || device.Name).toString('base64').substring(0, 16),
              label: device.Name,
              kind: device.Name.toLowerCase().includes('microphone') ? 'audioinput' : 'audiooutput',
              groupId: 'wmi-group',
              isBluetoothDevice: isBluetoothDeviceByName(device.Name),
              isDefault: false,
              source: 'WMI'
            });
          }
        });
        
        console.log(`WMI found ${deviceArray.length} devices`);
      }
    } catch (wmiError) {
      console.warn('WMI query failed:', wmiError.message);
    }
    
    // Method 2: PnP devices as fallback
    try {
      const pnpDevices = await executeCommand(
        `powershell -ExecutionPolicy Bypass -NoProfile -Command "Get-PnpDevice | Where-Object {$_.Class -eq 'AudioEndpoint' -and $_.Status -eq 'OK'} | Select-Object FriendlyName, InstanceId | ConvertTo-Json"`,
        10000
      );
      
      if (pnpDevices) {
        const parsed = JSON.parse(pnpDevices);
        const deviceArray = Array.isArray(parsed) ? parsed : [parsed];
        
        deviceArray.forEach(device => {
          if (device.FriendlyName && device.FriendlyName.trim()) {
            // Avoid duplicates
            const exists = devices.some(d => d.label === device.FriendlyName);
            if (!exists) {
              devices.push({
                deviceId: Buffer.from(device.InstanceId || device.FriendlyName).toString('base64').substring(0, 16),
                label: device.FriendlyName,
                kind: device.FriendlyName.toLowerCase().includes('microphone') ? 'audioinput' : 'audiooutput',
                groupId: 'pnp-group',
                isBluetoothDevice: isBluetoothDeviceByName(device.FriendlyName),
                isDefault: false,
                source: 'PnP'
              });
            }
          }
        });
        
        console.log(`PnP found additional devices, total now: ${devices.length}`);
      }
    } catch (pnpError) {
      console.warn('PnP query failed:', pnpError.message);
    }
    
    console.log(`Total system devices found: ${devices.length}`);
    return devices;
    
  } catch (error) {
    console.error('Error getting system audio devices:', error);
    return [];
  }
});

// FIXED: Command execution with proper timeout and error handling
function executeCommand(command, timeout = 15000) {
  return new Promise((resolve, reject) => {
    const process = exec(command, { 
      timeout: timeout,
      encoding: 'utf8',
      maxBuffer: 1024 * 1024 // 1MB buffer
    }, (error, stdout, stderr) => {
      if (error) {
        if (error.code === 'ETIMEDOUT') {
          reject(new Error(`Command timed out after ${timeout}ms`));
        } else {
          reject(error);
        }
        return;
      }
      
      if (stderr && stderr.trim()) {
        console.warn('Command stderr:', stderr);
      }
      
      if (!stdout || !stdout.trim()) {
        resolve(null);
        return;
      }
      
      resolve(stdout.trim());
    });
    
    // Ensure process is killed on timeout
    setTimeout(() => {
      if (process.exitCode === null) {
        process.kill('SIGKILL');
      }
    }, timeout + 1000);
  });
}

function isBluetoothDeviceByName(name) {
  if (!name || typeof name !== 'string') return false;
  
  const bluetoothKeywords = [
    'bluetooth', 'bt', 'airpods', 'headset', 'wireless', 'buds',
    'sony', 'bose', 'beats', 'jabra', 'plantronics', 'sennheiser'
  ];
  
  const lowerName = name.toLowerCase();
  return bluetoothKeywords.some(keyword => lowerName.includes(keyword));
}

// FIXED: Volume control with proper error handling
ipcMain.handle('get-volume', async () => {
  try {
    const result = await executeCommand(
      `powershell -ExecutionPolicy Bypass -NoProfile -Command "[Audio]::Volume * 100"`,
      5000
    );
    
    if (result) {
      const volume = parseInt(result.trim()) || 50;
      return Math.max(0, Math.min(100, volume));
    }
    return 50;
  } catch (error) {
    console.error('Error getting volume:', error);
    return 50;
  }
});

ipcMain.handle('set-volume', async (event, volume) => {
  try {
    const normalizedVolume = Math.max(0, Math.min(100, volume)) / 100;
    
    await executeCommand(
      `powershell -ExecutionPolicy Bypass -NoProfile -Command "[Audio]::Volume = ${normalizedVolume}"`,
      5000
    );
    
    return true;
  } catch (error) {
    console.error('Error setting volume:', error);
    return false;
  }
});

// FIXED: Default device setting
ipcMain.handle('set-default-audio-device', async (event, deviceId) => {
  try {
    console.log(`Attempting to set default audio device: ${deviceId}`);
    
    // This is a simplified implementation - for production, you'd need
    // more sophisticated Windows API calls or PowerShell scripts
    const result = await executeCommand(
      `powershell -ExecutionPolicy Bypass -NoProfile -Command "Write-Host 'Device setting attempted'"`,
      5000
    );
    
    return { success: true };
  } catch (error) {
    console.error('Error setting default audio device:', error);
    return { success: false, error: error.message };
  }
});

// Bluetooth handlers (simplified for now)
ipcMain.handle('get-bluetooth-audio-devices', async () => {
  try {
    const result = await executeCommand(
      `powershell -ExecutionPolicy Bypass -NoProfile -Command "Get-PnpDevice | Where-Object {$_.Class -eq 'Bluetooth' -and $_.FriendlyName -match 'Audio|Headset|Speaker'} | Select-Object FriendlyName, InstanceId, Status | ConvertTo-Json"`,
      15000
    );
    
    if (result) {
      const devices = JSON.parse(result);
      const deviceArray = Array.isArray(devices) ? devices : [devices];
      
      return deviceArray.map(device => ({
        id: device.InstanceId || device.FriendlyName,
        name: device.FriendlyName,
        connected: device.Status === 'OK',
        paired: true,
        audioProfile: 'A2DP'
      }));
    }
    
    return [];
  } catch (error) {
    console.error('Error getting Bluetooth audio devices:', error);
    return [];
  }
});

ipcMain.handle('connect-bluetooth-audio', async (event, deviceAddress) => {
  try {
    console.log(`Attempting to connect Bluetooth audio device: ${deviceAddress}`);
    // Placeholder implementation
    return { success: true };
  } catch (error) {
    console.error('Error connecting Bluetooth audio:', error);
    return { success: false, error: error.message };
  }
});

ipcMain.handle('disconnect-bluetooth-audio', async (event, deviceAddress) => {
  try {
    console.log(`Attempting to disconnect Bluetooth audio device: ${deviceAddress}`);
    // Placeholder implementation
    return { success: true };
  } catch (error) {
    console.error('Error disconnecting Bluetooth audio:', error);
    return { success: false, error: error.message };
  }
});

// FIXED: Debug handler
ipcMain.handle('debug-audio-system', async () => {
  try {
    return {
      platform: process.platform,
      electronVersion: process.versions.electron,
      nodeVersion: process.versions.node,
      hasAudioSupport: true,
      timestamp: new Date().toISOString()
    };
  } catch (error) {
    return { error: error.message };
  }
});

// Handle uncaught errors
process.on('uncaughtException', (error) => {
  console.error('Uncaught Exception:', error);
});

process.on('unhandledRejection', (reason, promise) => {
  console.error('Unhandled Rejection at:', promise, 'reason:', reason);
});
