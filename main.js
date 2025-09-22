// main.js
const { app, BrowserWindow, ipcMain } = require('electron');
const noble = require('@abandonware/noble');
const path = require('path');

let mainWindow;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false,
      webSecurity: false
    }
  });

  // Enable DevTools
  mainWindow.webContents.openDevTools();

  // Load Angular dev server instead of built files
  mainWindow.loadURL('http://localhost:4200');
  
  // Handle when the URL fails to load
  mainWindow.webContents.on('did-fail-load', () => {
    console.log('Failed to load Angular dev server. Make sure to run "ng serve" first.');
    // Fallback to built files if dev server is not running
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

// Initialize Noble when app is ready
let nobleReady = false;

noble.on('stateChange', (state) => {
  console.log('Noble state changed to:', state);
  if (state === 'poweredOn') {
    nobleReady = true;
  } else {
    nobleReady = false;
  }
});

// Handle BLE scan from Angular
ipcMain.handle('scan-bluetooth', async () => {
  console.log('Scan requested. Noble state:', noble.state);
  
  return new Promise((resolve, reject) => {
    let devices = [];
    let scanTimeout;
    
    const startScan = () => {
      console.log('Starting scan...');
      
      const onDiscover = (peripheral) => {
        const device = {
          name: peripheral.advertisement.localName || 'Unknown Device',
          id: peripheral.id,
          address: peripheral.address,
          rssi: peripheral.rssi
        };
        devices.push(device);
        console.log('Found device:', device.name);
      };
      
      noble.on('discover', onDiscover);
      
      noble.startScanning([], false, (err) => {
        if (err) {
          console.error('Start scanning error:', err);
          noble.removeListener('discover', onDiscover);
          reject(err);
          return;
        }
        
        scanTimeout = setTimeout(() => {
          noble.stopScanning();
          noble.removeListener('discover', onDiscover);
          console.log(`Scan completed. Found ${devices.length} devices`);
          resolve(devices);
        }, 5000);
      });
    };
    
    // Check if noble is ready
    if (noble.state === 'poweredOn') {
      startScan();
    } else if (noble.state === 'unknown' || noble.state === 'resetting') {
      console.log('Waiting for Bluetooth to be ready...');
      
      const stateChangeHandler = (state) => {
        console.log('State changed to:', state);
        if (state === 'poweredOn') {
          noble.removeListener('stateChange', stateChangeHandler);
          startScan();
        } else if (state === 'poweredOff' || state === 'unsupported' || state === 'unauthorized') {
          noble.removeListener('stateChange', stateChangeHandler);
          reject(new Error(`Bluetooth ${state}. Please enable Bluetooth and try again.`));
        }
      };
      
      noble.on('stateChange', stateChangeHandler);
      
      // Timeout if Bluetooth doesn't become ready
      setTimeout(() => {
        noble.removeListener('stateChange', stateChangeHandler);
        reject(new Error(`Bluetooth initialization timeout. Current state: ${noble.state}`));
      }, 10000);
    } else {
      reject(new Error(`Bluetooth ${noble.state}. Please enable Bluetooth and try again.`));
    }
  });
});

let connectedPeripheral = null;

// Connect to a device
ipcMain.handle('connect-bluetooth', async (event, deviceId) => {
  if (!nobleReady) throw new Error('Bluetooth not ready');

  return new Promise((resolve, reject) => {
    const onDiscover = (peripheral) => {
      if (peripheral.id === deviceId) {
        noble.stopScanning();
        connectedPeripheral = peripheral;

        peripheral.connect((err) => {
          if (err) {
            connectedPeripheral = null;
            reject(err);
            return;
          }

          console.log(`✅ Connected to ${peripheral.advertisement.localName || 'Unknown'}`);
          console.log('Peripheral state:', peripheral.state); // should be 'connected'

          // Monitor disconnect
          peripheral.once('disconnect', () => {
            console.log('⚠️ Device disconnected');
          });

          // Discover services and characteristics
          peripheral.discoverAllServicesAndCharacteristics((err, services, characteristics) => {
            if (err) {
              console.error('Error discovering services/characteristics', err);
              return;
            }

            console.log('--- Services ---');
            services.forEach(s => console.log(s.uuid));

            console.log('--- Characteristics ---');
            characteristics.forEach(c => console.log(`UUID: ${c.uuid}, Properties: ${c.properties}`));

            // Check for battery level (standard BLE characteristic 2A19)
            const batteryChar = characteristics.find(c => c.uuid === '2a19');
            if (batteryChar) {
              batteryChar.read((err, data) => {
                if (!err) {
                  console.log(`🔋 Battery Level: ${data.readUInt8(0)}%`);
                }
              });
            }
          });

          // Resolve with basic info
          resolve({
            id: peripheral.id,
            name: peripheral.advertisement.localName || 'Unknown',
          });
        });
      }
    };

    noble.on('discover', onDiscover);
    noble.startScanning([], false, (err) => {
      if (err) {
        noble.removeListener('discover', onDiscover);
        reject(err);
      }
    });

    // Timeout if device not found
    setTimeout(() => {
      noble.removeListener('discover', onDiscover);
      noble.stopScanning();
      reject(new Error('Device not found'));
    }, 5000);
  });
});


// Disconnect from the connected device
ipcMain.handle('disconnect-bluetooth', async () => {
  if (!connectedPeripheral) return { success: false, message: 'No device connected' };

  return new Promise((resolve, reject) => {
    connectedPeripheral.disconnect((err) => {
      if (err) {
        reject(err);
      } else {
        console.log(`Disconnected from ${connectedPeripheral.advertisement.localName || 'Unknown'}`);
        connectedPeripheral = null;
        resolve({ success: true });
      }
    });
  });
});
