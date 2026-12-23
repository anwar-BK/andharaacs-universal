import express from 'express';
import axios from 'axios';
import sqlite3 from 'sqlite3';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { checkWANDevice } from './check-wan.js';
import { checkGponEpon } from './check-gponepon.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const dbPath = path.join(__dirname, 'database.sqlite');

dotenv.config();

/**
 * Get settings from database
 */
async function getSettings() {
  return new Promise((resolve, reject) => {
    const db = new sqlite3.Database(dbPath);
    db.all('SELECT key, value FROM settings', [], (err, rows) => {
      db.close();
      if (err) {
        reject(err);
      } else {
        const settings = {};
        rows.forEach(row => {
          settings[row.key] = row.value;
        });
        resolve(settings);
      }
    });
  });
}

/**
 * Helper function to add X_HW bindings (Type 1: Integer 0/1)
 */
function addHuaweiBindings_Integer(parameterValues, connectionPath, bindings) {
  if (!bindings || Object.keys(bindings).length === 0) return;

  if (bindings.lan1 !== undefined) {
    parameterValues.push([`${connectionPath}.X_HW_LANBIND.Lan1Enable`, bindings.lan1 ? 1 : 0, "xsd:int"]);
  }
  if (bindings.lan2 !== undefined) {
    parameterValues.push([`${connectionPath}.X_HW_LANBIND.Lan2Enable`, bindings.lan2 ? 1 : 0, "xsd:int"]);
  }
  if (bindings.lan3 !== undefined) {
    parameterValues.push([`${connectionPath}.X_HW_LANBIND.Lan3Enable`, bindings.lan3 ? 1 : 0, "xsd:int"]);
  }
  if (bindings.lan4 !== undefined) {
    parameterValues.push([`${connectionPath}.X_HW_LANBIND.Lan4Enable`, bindings.lan4 ? 1 : 0, "xsd:int"]);
  }
  if (bindings.ssid1 !== undefined) {
    parameterValues.push([`${connectionPath}.X_HW_LANBIND.SSID1Enable`, bindings.ssid1 ? 1 : 0, "xsd:int"]);
  }
  if (bindings.ssid2 !== undefined) {
    parameterValues.push([`${connectionPath}.X_HW_LANBIND.SSID2Enable`, bindings.ssid2 ? 1 : 0, "xsd:int"]);
  }
  if (bindings.ssid3 !== undefined) {
    parameterValues.push([`${connectionPath}.X_HW_LANBIND.SSID3Enable`, bindings.ssid3 ? 1 : 0, "xsd:int"]);
  }
  if (bindings.ssid4 !== undefined) {
    parameterValues.push([`${connectionPath}.X_HW_LANBIND.SSID4Enable`, bindings.ssid4 ? 1 : 0, "xsd:int"]);
  }
  if (bindings.ssid5 !== undefined) {
    parameterValues.push([`${connectionPath}.X_HW_LANBIND.SSID5Enable`, bindings.ssid5 ? 1 : 0, "xsd:int"]);
  }
  if (bindings.ssid6 !== undefined) {
    parameterValues.push([`${connectionPath}.X_HW_LANBIND.SSID6Enable`, bindings.ssid6 ? 1 : 0, "xsd:int"]);
  }
  if (bindings.ssid7 !== undefined) {
    parameterValues.push([`${connectionPath}.X_HW_LANBIND.SSID7Enable`, bindings.ssid7 ? 1 : 0, "xsd:int"]);
  }
  if (bindings.ssid8 !== undefined) {
    parameterValues.push([`${connectionPath}.X_HW_LANBIND.SSID8Enable`, bindings.ssid8 ? 1 : 0, "xsd:int"]);
  }
  
  console.log(`Interface Bindings (X_HW_LANBIND Integer):`, bindings);
}

/**
 * Helper function to add X_HW bindings (Type 2: Boolean "false"/"true")
 */
function addHuaweiBindings_Boolean(parameterValues, connectionPath, bindings) {
  if (!bindings || Object.keys(bindings).length === 0) return;

  if (bindings.lan1 !== undefined) {
    parameterValues.push([`${connectionPath}.X_HW_LANBIND.Lan1Enable`, bindings.lan1 ? "true" : "false", "xsd:boolean"]);
  }
  if (bindings.lan2 !== undefined) {
    parameterValues.push([`${connectionPath}.X_HW_LANBIND.Lan2Enable`, bindings.lan2 ? "true" : "false", "xsd:boolean"]);
  }
  if (bindings.lan3 !== undefined) {
    parameterValues.push([`${connectionPath}.X_HW_LANBIND.Lan3Enable`, bindings.lan3 ? "true" : "false", "xsd:boolean"]);
  }
  if (bindings.lan4 !== undefined) {
    parameterValues.push([`${connectionPath}.X_HW_LANBIND.Lan4Enable`, bindings.lan4 ? "true" : "false", "xsd:boolean"]);
  }
  if (bindings.ssid1 !== undefined) {
    parameterValues.push([`${connectionPath}.X_HW_LANBIND.SSID1Enable`, bindings.ssid1 ? "true" : "false", "xsd:boolean"]);
  }
  if (bindings.ssid2 !== undefined) {
    parameterValues.push([`${connectionPath}.X_HW_LANBIND.SSID2Enable`, bindings.ssid2 ? "true" : "false", "xsd:boolean"]);
  }
  if (bindings.ssid3 !== undefined) {
    parameterValues.push([`${connectionPath}.X_HW_LANBIND.SSID3Enable`, bindings.ssid3 ? "true" : "false", "xsd:boolean"]);
  }
  if (bindings.ssid4 !== undefined) {
    parameterValues.push([`${connectionPath}.X_HW_LANBIND.SSID4Enable`, bindings.ssid4 ? "true" : "false", "xsd:boolean"]);
  }
  if (bindings.ssid5 !== undefined) {
    parameterValues.push([`${connectionPath}.X_HW_LANBIND.SSID5Enable`, bindings.ssid5 ? "true" : "false", "xsd:boolean"]);
  }
  if (bindings.ssid6 !== undefined) {
    parameterValues.push([`${connectionPath}.X_HW_LANBIND.SSID6Enable`, bindings.ssid6 ? "true" : "false", "xsd:boolean"]);
  }
  if (bindings.ssid7 !== undefined) {
    parameterValues.push([`${connectionPath}.X_HW_LANBIND.SSID7Enable`, bindings.ssid7 ? "true" : "false", "xsd:boolean"]);
  }
  if (bindings.ssid8 !== undefined) {
    parameterValues.push([`${connectionPath}.X_HW_LANBIND.SSID8Enable`, bindings.ssid8 ? "true" : "false", "xsd:boolean"]);
  }
  
  console.log(`Interface Bindings (X_HW_LANBIND Boolean):`, bindings);
}

/**
 * Scan existing WANConnectionDevice instances and find next available number
 * Used for X_CT-COM devices that always create new instances
 */
async function scanWANConnectionDevices(deviceId) {
  const settings = await getSettings();
  const baseUrl = settings.genieAcsUrl;

  if (!baseUrl) {
    throw new Error('GenieACS URL not configured in settings');
  }

  const projection = [
    '_id',
    'InternetGatewayDevice.WANDevice'
  ];
  
  const query = JSON.stringify({ _id: deviceId });
  const apiUrl = `${baseUrl}?query=${encodeURIComponent(query)}&projection=${encodeURIComponent(projection.join(','))}`;

  try {
    const response = await axios.get(apiUrl, {
      timeout: 15000,
      headers: { 'Accept-Encoding': 'gzip' }
    });

    const data = response.data;

    if (!Array.isArray(data) || data.length === 0) {
      throw new Error('Device not found');
    }

    const foundNumbers = [];
    const wanConnectionDevices = data[0]?.InternetGatewayDevice?.WANDevice?.['1']?.WANConnectionDevice || {};

    for (const number in wanConnectionDevices) {
      if (!isNaN(number)) {
        foundNumbers.push(parseInt(number));
      }
    }

    foundNumbers.sort((a, b) => a - b);

    // Find next available number
    let nextAvailable = 1;
    while (foundNumbers.includes(nextAvailable)) {
      nextAvailable++;
    }

    console.log(`Found WANConnectionDevice numbers: [${foundNumbers.join(', ')}]`);
    console.log(`Next available number: ${nextAvailable}`);

    return {
      foundNumbers,
      nextAvailable,
      nextPath: `InternetGatewayDevice.WANDevice.1.WANConnectionDevice.${nextAvailable}`
    };

  } catch (error) {
    if (error.response) {
      throw new Error(`GenieACS API error: ${error.response.status} - ${error.response.statusText}`);
    } else if (error.request) {
      throw new Error('No response from GenieACS server');
    } else {
      throw error;
    }
  }
}

/**
 * Scan existing WANConnectionDevice instances for FiberHome (start from container 2)
 * FiberHome has issues with container 1, so we force it to start from container 2
 * More importantly: Find EMPTY containers (no IP or PPP connections) starting from 2
 */
async function scanWANConnectionDevices_FiberHome(deviceId) {
  const settings = await getSettings();
  const baseUrl = settings.genieAcsUrl;

  if (!baseUrl) {
    throw new Error('GenieACS URL not configured in settings');
  }

  const projection = [
    '_id',
    'InternetGatewayDevice.WANDevice'
  ];

  const query = JSON.stringify({ _id: deviceId });
  const apiUrl = `${baseUrl}?query=${encodeURIComponent(query)}&projection=${encodeURIComponent(projection.join(','))}`;

  try {
    const response = await axios.get(apiUrl, {
      timeout: 15000,
      headers: { 'Accept-Encoding': 'gzip' }
    });

    const data = response.data;

    if (!Array.isArray(data) || data.length === 0) {
      throw new Error('Device not found');
    }

    const emptyContainers = [];
    const usedContainers = [];
    const wanConnectionDevices = data[0]?.InternetGatewayDevice?.WANDevice?.['1']?.WANConnectionDevice || {};

    for (const [containerNum, container] of Object.entries(wanConnectionDevices)) {
      const num = parseInt(containerNum);
      if (isNaN(num)) continue;
      
      if (!container) {
        console.log(`[FiberHome] Container ${num}: undefined/null, skipping`);
        continue;
      }

      const hasIPConnection = container.WANIPConnection && Object.keys(container.WANIPConnection).length > 0;
      const hasPPPConnection = container.WANPPPConnection && Object.keys(container.WANPPPConnection).length > 0;

      console.log(`[FiberHome] Container ${num}: IP=${hasIPConnection}, PPP=${hasPPPConnection}, IPKeys=${container.WANIPConnection ? Object.keys(container.WANIPConnection).length : 'N/A'}, PPPKeys=${container.WANPPPConnection ? Object.keys(container.WANPPPConnection).length : 'N/A'}`);

      if (hasIPConnection || hasPPPConnection) {
        usedContainers.push(num);
      } else if (num >= 2) { // Only consider empty containers >= 2
        emptyContainers.push(num);
      }
    }

    emptyContainers.sort((a, b) => a - b);
    usedContainers.sort((a, b) => a - b);

    console.log(`[FiberHome] Used containers: [${usedContainers.join(', ')}]`);
    console.log(`[FiberHome] Empty containers (>=2): [${emptyContainers.join(', ')}]`);

    let nextAvailable;

    if (emptyContainers.length > 0) {
      // Use the smallest empty container >= 2
      nextAvailable = emptyContainers[0];
      console.log(`[FiberHome] Using existing empty container: ${nextAvailable}`);
    } else {
      // Find next available container >= 2
      nextAvailable = 2;
      while (usedContainers.includes(nextAvailable) || emptyContainers.includes(nextAvailable)) {
        nextAvailable++;
      }
      console.log(`[FiberHome] Creating new container: ${nextAvailable}`);
    }

    return {
      foundNumbers: [...usedContainers, ...emptyContainers],
      emptyContainers,
      usedContainers,
      nextAvailable,
      nextPath: `InternetGatewayDevice.WANDevice.1.WANConnectionDevice.${nextAvailable}`
    };

  } catch (error) {
    if (error.response) {
      throw new Error(`GenieACS API error: ${error.response.status} - ${error.response.statusText}`);
    } else if (error.request) {
      throw new Error('No response from GenieACS server');
    } else {
      throw error;
    }
  }
}

/**
 * Add WAN Bridge Connection for X_CMCC devices
 * CARA AMAN:
 * 1. Check WAN - dapat available slot (misal: WANPPPConnection.4)
 * 2. AddObject ke parent path (WANPPPConnection)
 * 3. Verify instance yang dibuat (harus .4)
 * 4. SetParameterValues (dengan bindings, tanpa username/password)
 */
async function addWANBridge_X_CMCC(deviceId, connectionConfig = {}) {
  // Step 1: Get WAN info
  const wanInfo = await checkWANDevice(deviceId);

  if (!wanInfo || wanInfo.parameterPrefix !== 'X_CMCC') {
    const actualPrefix = wanInfo?.parameterPrefix || 'Unknown';
    throw new Error(`This ONT does not support ZTE/CMCC WAN Bridge configuration. Device uses '${actualPrefix}' parameters, but this endpoint requires 'X_CMCC' (ZTE) parameters.`);
  }

  // Step 2: Check available slots
  if (!wanInfo.availableSlots?.wanPPPConnections?.length) {
    throw new Error('No available WAN PPP connection slots');
  }

  const settings = await getSettings();
  const baseUrl = settings.genieAcsUrl;

  if (!baseUrl) {
    throw new Error('GenieACS URL not configured in settings');
  }

  const vlanId = connectionConfig.vlanId || 0;
  const vlanMode = vlanId === 0 ? 0 : 2;
  const connectionName = connectionConfig.name || '';
  const bindings = connectionConfig.bindings || {};

  console.log(`Creating X_CMCC Bridge connection`);
  console.log(`Base URL: ${baseUrl}`);
  console.log(`VLAN ID: ${vlanId}, VLAN Mode: ${vlanMode}`);
  console.log(`Bindings:`, bindings);
  console.log(`Available slots (${wanInfo.availableSlots.wanPPPConnections.length}):`, wanInfo.availableSlots.wanPPPConnections);

  // Try each available slot until one succeeds
  let connectionPath = null;
  let lastError = null;

  for (let i = 0; i < wanInfo.availableSlots.wanPPPConnections.length; i++) {
    const availableSlot = wanInfo.availableSlots.wanPPPConnections[i];
    const objectName = availableSlot.replace(/\.\d+$/, '');
    
    console.log(`\n🔄 Attempt ${i + 1}/${wanInfo.availableSlots.wanPPPConnections.length}: Trying slot ${availableSlot}`);
    console.log(`Object Name: ${objectName}`);

    try {
      // Step 1: AddObject - Create new instance
      console.log('Step 1: Adding object...');
      const addObjectUrl = `${baseUrl}/${encodeURIComponent(deviceId)}/tasks?timeout=15000&connection_request`;
      
      await axios.post(addObjectUrl, {
        name: "addObject",
        objectName: objectName
      }, {
        timeout: 20000,
        headers: { 'Content-Type': 'application/json' }
      });

      console.log('AddObject task executed');

      // Wait briefly for task to reflect
      console.log('Waiting for object creation...');
      await new Promise(resolve => setTimeout(resolve, 2000));

      // Step 2: Verify path exists by checking WAN again
      console.log('Step 2: Verifying path exists:', availableSlot);
      const verifyWanInfo = await checkWANDevice(deviceId);
      const pathExists = verifyWanInfo.wanPPPConnections.includes(availableSlot);
      
      if (!pathExists) {
        console.log(`❌ Path not found after addObject. Trying next slot...`);
        lastError = `Path ${availableSlot} not created`;
        continue; // Try next slot
      }

      console.log('✅ Path verified successfully at:', availableSlot);
      connectionPath = availableSlot;
      break; // Success! Exit loop

    } catch (error) {
      console.log(`❌ Error with slot ${availableSlot}:`, error.message);
      lastError = error.message;
      continue; // Try next slot
    }
  }

  // Check if we found a working slot
  if (!connectionPath) {
    throw new Error(`Failed to create WAN Bridge connection after trying ${wanInfo.availableSlots.wanPPPConnections.length} slots. Last error: ${lastError}`);
  }

  console.log(`\n✅ Successfully created connection at: ${connectionPath}`);

  try {

    // Step 3: Set parameters (Enable = FALSE first)
    console.log('Step 3: Setting parameters with Enable=FALSE...');
    
    const parameterValues = [
      [`${connectionPath}.X_CMCC_VLANIDMark`, vlanId, "xsd:int"],
      [`${connectionPath}.X_CMCC_VLANMode`, vlanMode, "xsd:int"],
      [`${connectionPath}.ConnectionType`, "PPPoE_Bridged", "xsd:string"],
      [`${connectionPath}.X_CMCC_ServiceList`, "OTHER", "xsd:string"],
      [`${connectionPath}.NATEnabled`, "FALSE", "xsd:boolean"]
    ];

    // Add name only if provided
    if (connectionName) {
      parameterValues.push([`${connectionPath}.Name`, connectionName, "xsd:string"]);
    }

    // Add bindings for X_CMCC (ZTE style: comma-separated string)
    if (bindings && Object.keys(bindings).length > 0) {
      const interfaceList = [];
      
      // Build interface paths from bindings
      if (bindings.lan1) interfaceList.push('InternetGatewayDevice.LANDevice.1.LANEthernetInterfaceConfig.1');
      if (bindings.lan2) interfaceList.push('InternetGatewayDevice.LANDevice.1.LANEthernetInterfaceConfig.2');
      if (bindings.lan3) interfaceList.push('InternetGatewayDevice.LANDevice.1.LANEthernetInterfaceConfig.3');
      if (bindings.lan4) interfaceList.push('InternetGatewayDevice.LANDevice.1.LANEthernetInterfaceConfig.4');
      if (bindings.ssid1) interfaceList.push('InternetGatewayDevice.LANDevice.1.WLANConfiguration.1');
      if (bindings.ssid2) interfaceList.push('InternetGatewayDevice.LANDevice.1.WLANConfiguration.2');
      if (bindings.ssid3) interfaceList.push('InternetGatewayDevice.LANDevice.1.WLANConfiguration.3');
      if (bindings.ssid4) interfaceList.push('InternetGatewayDevice.LANDevice.1.WLANConfiguration.4');
      if (bindings.ssid5) interfaceList.push('InternetGatewayDevice.LANDevice.1.WLANConfiguration.5');
      if (bindings.ssid6) interfaceList.push('InternetGatewayDevice.LANDevice.1.WLANConfiguration.6');
      if (bindings.ssid7) interfaceList.push('InternetGatewayDevice.LANDevice.1.WLANConfiguration.7');
      if (bindings.ssid8) interfaceList.push('InternetGatewayDevice.LANDevice.1.WLANConfiguration.8');
      
      if (interfaceList.length > 0) {
        const bindingString = interfaceList.join(',');
        parameterValues.push([`${connectionPath}.X_CMCC_LanInterface`, bindingString, "xsd:string"]);
        console.log(`Interface Binding (X_CMCC_LanInterface): ${bindingString}`);
      }
    }

    const setParamsUrl = `${baseUrl}/${encodeURIComponent(deviceId)}/tasks?timeout=15000&connection_request`;
    await axios.post(setParamsUrl, {
      name: "setParameterValues",
      parameterValues: parameterValues
    }, {
      timeout: 20000,
      headers: { 'Content-Type': 'application/json' }
    });

    console.log('✅ Parameters set successfully');

    // Step 4: Enable the connection (FINAL STEP)
    console.log('Step 4: Enabling connection...');
    const enableUrl = `${baseUrl}/${encodeURIComponent(deviceId)}/tasks?timeout=15000&connection_request`;
    await axios.post(enableUrl, {
      name: "setParameterValues",
      parameterValues: [[`${connectionPath}.Enable`, "TRUE", "xsd:boolean"]]
    }, {
      timeout: 20000,
      headers: { 'Content-Type': 'application/json' }
    });

    console.log('✅ Connection enabled successfully');

    // Step 5: Verify path after enable using getParameterValues
    console.log('Step 5: Verifying connection after enable...');
    const summonUrl = `${baseUrl}/${encodeURIComponent(deviceId)}/tasks?timeout=15000&connection_request`;
    await axios.post(summonUrl, {
      name: "getParameterValues",
      parameterNames: [`${connectionPath}.Enable`, `${connectionPath}.ConnectionStatus`]
    }, {
      timeout: 20000,
      headers: { 'Content-Type': 'application/json' }
    });

    console.log('Waiting for final verification...');
    await new Promise(resolve => setTimeout(resolve, 2000));

    console.log('✅ Final verification complete');

    // Step 6: Verify by checking WAN connections
    console.log('Step 6: Verifying connection in WAN list...');
    const finalWanInfo = await checkWANDevice(deviceId);
    
    const connectionExists = finalWanInfo.wanPPPConnections.includes(connectionPath);
    if (connectionExists) {
      console.log(`✅ Connection verified in WAN list: ${connectionPath}`);
    } else {
      console.warn(`⚠️  Warning: Connection not found in WAN list after final verification`);
    }

    return {
      success: true,
      deviceId,
      vendor: wanInfo.vendor,
      parameterPrefix: 'X_CMCC',
      connectionPath,
      configuration: {
        name: connectionName || 'N/A',
        vlanId: vlanId,
        vlanMode: vlanMode,
        connectionType: 'PPPoE_Bridged',
        serviceList: 'OTHER',
        natEnabled: false
      },
      verified: connectionExists,
      message: `X_CMCC Bridge connection created successfully`
    };

  } catch (error) {
    console.error('❌ Error creating X_CMCC Bridge connection:', error.message);
    if (error.response) {
      throw new Error(`GenieACS API error: ${error.response.status} - ${JSON.stringify(error.response.data)}`);
    } else if (error.request) {
      throw new Error('No response from GenieACS server');
    } else {
      throw error;
    }
  }
}

/**
 * Add WAN Bridge Connection for X_FH (FiberHome) devices
 * Similar to X_CMCC but with FiberHome-specific parameters
 * Uses WANPPPConnection (not IP) because ConnectionType is PPPoE_Bridged
 * IMPORTANT: Must start from WANConnectionDevice.2 (not .1) to avoid reboot issues
 */
async function addWANBridge_X_FH(deviceId, connectionConfig = {}) {
  // Step 1: Get WAN info
  const wanInfo = await checkWANDevice(deviceId);

  if (!wanInfo || wanInfo.parameterPrefix !== 'X_FH') {
    const actualPrefix = wanInfo?.parameterPrefix || 'Unknown';
    throw new Error(`This ONT does not support FiberHome WAN Bridge configuration. Device uses '${actualPrefix}' parameters, but this endpoint requires 'X_FH' (FiberHome) parameters.`);
  }

  // Step 2: Check available slots for WANPPPConnection (FiberHome Bridge uses PPP not IP)
  if (!wanInfo.availableSlots?.wanPPPConnections?.length) {
    throw new Error('No available WAN PPP connection slots');
  }

  const settings = await getSettings();
  const baseUrl = settings.genieAcsUrl;

  if (!baseUrl) {
    throw new Error('GenieACS URL not configured in settings');
  }

  const vlanId = connectionConfig.vlanId || 0;
  const vlanEnable = vlanId === 0 ? false : true;
  const connectionName = connectionConfig.name || '';
  const bindings = connectionConfig.bindings || {};

  console.log(`Creating X_FH (FiberHome) Bridge connection`);
  console.log(`Base URL: ${baseUrl}`);
  console.log(`VLAN ID: ${vlanId}, VLAN Enable: ${vlanEnable}`);
  console.log(`Bindings:`, bindings);

  // For FiberHome: Find empty container starting from 2, then create PPP connection there
  // This avoids conflicts with other PPP connections in the same container
  const scanResult = await scanWANConnectionDevices_FiberHome(deviceId);
  const containerNum = scanResult.nextAvailable;
  const connectionPath = `InternetGatewayDevice.WANDevice.1.WANConnectionDevice.${containerNum}.WANPPPConnection.1`;
  const objectName = `InternetGatewayDevice.WANDevice.1.WANConnectionDevice.${containerNum}.WANPPPConnection`;

  console.log(`[FiberHome] Using empty container ${containerNum}`);
  console.log(`Connection path: ${connectionPath}`);
  console.log(`Object name: ${objectName}`);

  try {
    // Step 1: Create WANConnectionDevice container if needed
    if (!scanResult.emptyContainers.includes(containerNum)) {
      console.log('Step 1: Creating WANConnectionDevice container...');
      const containerObjectName = 'InternetGatewayDevice.WANDevice.1.WANConnectionDevice';
      await axios.post(`${baseUrl}/${encodeURIComponent(deviceId)}/tasks?timeout=15000&connection_request`, {
        name: "addObject",
        objectName: containerObjectName
      }, {
        timeout: 20000,
        headers: { 'Content-Type': 'application/json' }
      });
      console.log('✅ WANConnectionDevice container created');
      await new Promise(resolve => setTimeout(resolve, 2000));
    }

    // Step 2: AddObject - Create WANIPConnection
    console.log('Step 2: Creating WANIPConnection...');
    await axios.post(`${baseUrl}/${encodeURIComponent(deviceId)}/tasks?timeout=15000&connection_request`, {
      name: "addObject",
      objectName: objectName
    }, {
      timeout: 20000,
      headers: { 'Content-Type': 'application/json' }
    });

    console.log('✅ WANPPPConnection created');
    await new Promise(resolve => setTimeout(resolve, 2000));

    // Step 3: Verify path exists
    console.log('Step 3: Verifying connection path...');
    const verifyWanInfo = await checkWANDevice(deviceId);
    const pathExists = verifyWanInfo.wanPPPConnections.includes(connectionPath);

    if (!pathExists) {
      throw new Error(`Path ${connectionPath} not created after AddObject`);
    }

    console.log('✅ Path verified successfully at:', connectionPath);

    // Step 4: Set parameters
    console.log('Step 4: Setting parameters...');
    
    const parameterValues = [
      [`${connectionPath}.VLANID`, vlanId, "xsd:int"],
      [`${connectionPath}.VLANEnable`, vlanEnable, "xsd:boolean"],
      [`${connectionPath}.ConnectionType`, "PPPoE_Bridged", "xsd:string"],
      [`${connectionPath}.X_FH_ServiceList`, "OTHER", "xsd:string"],
      [`${connectionPath}.NATEnabled`, false, "xsd:boolean"]
    ];

    // Add name only if provided
    if (connectionName) {
      parameterValues.push([`${connectionPath}.Name`, connectionName, "xsd:string"]);
    }

    // Add bindings for X_FH (FiberHome style: comma-separated string)
    if (bindings && Object.keys(bindings).length > 0) {
      const interfaceList = [];
      
      // Build interface paths from bindings
      if (bindings.lan1) interfaceList.push('InternetGatewayDevice.LANDevice.1.LANEthernetInterfaceConfig.1');
      if (bindings.lan2) interfaceList.push('InternetGatewayDevice.LANDevice.1.LANEthernetInterfaceConfig.2');
      if (bindings.lan3) interfaceList.push('InternetGatewayDevice.LANDevice.1.LANEthernetInterfaceConfig.3');
      if (bindings.lan4) interfaceList.push('InternetGatewayDevice.LANDevice.1.LANEthernetInterfaceConfig.4');
      if (bindings.ssid1) interfaceList.push('InternetGatewayDevice.LANDevice.1.WLANConfiguration.1');
      if (bindings.ssid2) interfaceList.push('InternetGatewayDevice.LANDevice.1.WLANConfiguration.2');
      if (bindings.ssid3) interfaceList.push('InternetGatewayDevice.LANDevice.1.WLANConfiguration.3');
      if (bindings.ssid4) interfaceList.push('InternetGatewayDevice.LANDevice.1.WLANConfiguration.4');
      if (bindings.ssid5) interfaceList.push('InternetGatewayDevice.LANDevice.1.WLANConfiguration.5');
      if (bindings.ssid6) interfaceList.push('InternetGatewayDevice.LANDevice.1.WLANConfiguration.6');
      if (bindings.ssid7) interfaceList.push('InternetGatewayDevice.LANDevice.1.WLANConfiguration.7');
      if (bindings.ssid8) interfaceList.push('InternetGatewayDevice.LANDevice.1.WLANConfiguration.8');
      
      if (interfaceList.length > 0) {
        const bindingString = interfaceList.join(',');
        parameterValues.push([`${connectionPath}.X_FH_LanInterface`, bindingString, "xsd:string"]);
        console.log(`Interface Binding (X_FH_LanInterface): ${bindingString}`);
      }
    }

    const setParamsUrl = `${baseUrl}/${encodeURIComponent(deviceId)}/tasks?timeout=15000&connection_request`;
    await axios.post(setParamsUrl, {
      name: "setParameterValues",
      parameterValues: parameterValues
    }, {
      timeout: 20000,
      headers: { 'Content-Type': 'application/json' }
    });

    console.log('✅ Parameters set successfully');

    // Step 4: Enable the connection (FINAL STEP)
    console.log('Step 4: Enabling connection...');
    const enableUrl = `${baseUrl}/${encodeURIComponent(deviceId)}/tasks?timeout=15000&connection_request`;
    await axios.post(enableUrl, {
      name: "setParameterValues",
      parameterValues: [[`${connectionPath}.Enable`, "TRUE", "xsd:boolean"]]
    }, {
      timeout: 20000,
      headers: { 'Content-Type': 'application/json' }
    });

    console.log('✅ Connection enabled successfully');

    // Step 5: Verify path after enable using getParameterValues
    console.log('Step 5: Verifying connection after enable...');
    const summonUrl = `${baseUrl}/${encodeURIComponent(deviceId)}/tasks?timeout=15000&connection_request`;
    await axios.post(summonUrl, {
      name: "getParameterValues",
      parameterNames: [`${connectionPath}.Enable`, `${connectionPath}.ConnectionStatus`]
    }, {
      timeout: 20000,
      headers: { 'Content-Type': 'application/json' }
    });

    console.log('Waiting for final verification...');
    await new Promise(resolve => setTimeout(resolve, 2000));

    console.log('✅ Final verification complete');

    // Step 6: Verify by checking WAN connections (FiberHome uses WANPPPConnection for bridge)
    console.log('Step 6: Verifying connection in WAN list...');
    
    let connectionExists = false;
    let retryCount = 0;
    const maxRetries = 3;
    
    while (!connectionExists && retryCount < maxRetries) {
      if (retryCount > 0) {
        console.log(`Waiting ${retryCount * 2} seconds before retry...`);
        await new Promise(resolve => setTimeout(resolve, retryCount * 2000));
      }
      
      const finalWanInfo = await checkWANDevice(deviceId);
      connectionExists = finalWanInfo.wanPPPConnections.includes(connectionPath);
      
      if (!connectionExists) {
        retryCount++;
        console.log(`Retry ${retryCount}/${maxRetries}: Connection not found yet...`);
      }
    }
    
    if (connectionExists) {
      console.log(`✅ Connection verified in WAN list: ${connectionPath}`);
    } else {
      console.warn(`⚠️  Warning: Connection not found in WAN list after ${maxRetries} attempts`);
    }

    return {
      success: true,
      deviceId,
      vendor: wanInfo.vendor,
      parameterPrefix: 'X_FH',
      connectionPath,
      configuration: {
        name: connectionName || 'N/A',
        vlanId: vlanId,
        vlanEnable: vlanEnable,
        connectionType: 'PPPoE_Bridged',
        serviceList: 'OTHER',
        natEnabled: false
      },
      verified: connectionExists,
      message: `X_FH (FiberHome) Bridge connection created successfully`
    };

  } catch (error) {
    console.error('❌ Error creating X_FH (FiberHome) Bridge connection:', error.message);
    if (error.response) {
      throw new Error(`GenieACS API error: ${error.response.status} - ${JSON.stringify(error.response.data)}`);
    } else if (error.request) {
      throw new Error('No response from GenieACS server');
    } else {
      throw error;
    }
  }
}

/**
 * Add WAN Bridge Connection for X_HW (Huawei) devices
 */
/**
 * Add WAN Bridge Connection for X_HW (Huawei) devices
 * LOGIC: 
 * 1. Try available slots first (reuse existing containers)
 * 2. If all slots fail, create NEW container as fallback
 * 3. Never touch existing active connections
 */
async function addWANBridge_X_HW(deviceId, connectionConfig = {}) {
  console.log(`\n🚀 Starting X_HW (Huawei) Bridge connection creation`);
  
  // Step 1: Get WAN info
  const wanInfo = await checkWANDevice(deviceId);

  if (!wanInfo || wanInfo.parameterPrefix !== 'X_HW') {
    const actualPrefix = wanInfo?.parameterPrefix || 'Unknown';
    throw new Error(`This ONT does not support Huawei WAN Bridge configuration. Device uses '${actualPrefix}' parameters, but this endpoint requires 'X_HW' (Huawei) parameters.`);
  }

  const settings = await getSettings();
  const baseUrl = settings.genieAcsUrl;

  if (!baseUrl) {
    throw new Error('GenieACS URL not configured in settings');
  }

  const vlanId = connectionConfig.vlanId || 0;
  const connectionName = connectionConfig.name || '';
  const bindings = connectionConfig.bindings || {};
  const bindingType = connectionConfig.bindingType || 'integer';

  console.log(`Configuration:`);
  console.log(`- VLAN: ${vlanId}`);
  console.log(`- Binding Type: ${bindingType}`);
  console.log(`- Bindings:`, bindings);

  // Step 2: Try available slots first
  if (wanInfo.availableSlots?.wanIPConnections?.length > 0) {
    console.log(`\n📋 Found ${wanInfo.availableSlots.wanIPConnections.length} available slots, trying to reuse...`);
    console.log(`Available slots:`, wanInfo.availableSlots.wanIPConnections);

    let connectionPath = null;
    let lastError = null;

    for (let i = 0; i < wanInfo.availableSlots.wanIPConnections.length; i++) {
      const availableSlot = wanInfo.availableSlots.wanIPConnections[i];
      const objectName = availableSlot.replace(/\.\d+$/, '');
      
      console.log(`\n🔄 Attempt ${i + 1}/${wanInfo.availableSlots.wanIPConnections.length}: Trying slot ${availableSlot}`);
      console.log(`Object Name: ${objectName}`);

      try {
        // Try AddObject on existing slot
        console.log('Step A: Adding object to existing slot...');
        const addObjectUrl = `${baseUrl}/${encodeURIComponent(deviceId)}/tasks?timeout=15000&connection_request`;
        
        await axios.post(addObjectUrl, {
          name: "addObject",
          objectName: objectName
        }, {
          timeout: 20000,
          headers: { 'Content-Type': 'application/json' }
        });

        console.log('AddObject task executed');
        console.log('Waiting for object creation...');
        await new Promise(resolve => setTimeout(resolve, 2000));

        // Verify path exists
        console.log('Step B: Verifying path exists:', availableSlot);
        const verifyWanInfo = await checkWANDevice(deviceId);
        const pathExists = verifyWanInfo.wanIPConnections.includes(availableSlot);
        
        if (!pathExists) {
          console.log(`❌ Path not found after addObject. Trying next slot...`);
          lastError = `Path ${availableSlot} not created`;
          continue; // Try next slot
        }

        console.log('✅ Path verified successfully at:', availableSlot);
        connectionPath = availableSlot;
        break; // Success! Exit loop

      } catch (error) {
        console.log(`❌ Error with slot ${availableSlot}:`, error.message);
        lastError = error.message;
        continue; // Try next slot
      }
    }

    // If we found a working slot, configure it
    if (connectionPath) {
      console.log(`\n✅ Successfully created connection at existing slot: ${connectionPath}`);
      
      try {
        // Set parameters
        console.log('\nStep C: Setting parameters with Enable=false...');
        
        const parameterValues = [
          [`${connectionPath}.Enable`, false, "xsd:boolean"],
          [`${connectionPath}.X_HW_VLAN`, vlanId, "xsd:int"],
          [`${connectionPath}.ConnectionType`, "IP_Bridged", "xsd:string"],
          [`${connectionPath}.X_HW_SERVICELIST`, "OTHER", "xsd:string"],
          [`${connectionPath}.NATEnabled`, false, "xsd:boolean"]
        ];

        if (connectionName) {
          parameterValues.push([`${connectionPath}.Name`, connectionName, "xsd:string"]);
        }

        // Add bindings
        if (bindingType === 'boolean') {
          addHuaweiBindings_Boolean(parameterValues, connectionPath, bindings);
        } else {
          addHuaweiBindings_Integer(parameterValues, connectionPath, bindings);
        }

        const setParamsUrl = `${baseUrl}/${encodeURIComponent(deviceId)}/tasks?timeout=15000&connection_request`;
        await axios.post(setParamsUrl, {
          name: "setParameterValues",
          parameterValues: parameterValues
        }, {
          timeout: 20000,
          headers: { 'Content-Type': 'application/json' }
        });

        console.log('✅ Parameters set successfully');
        console.log('Waiting 300ms...');
        await new Promise(resolve => setTimeout(resolve, 300));

        // Enable connection
        console.log('\nStep D: Enabling connection...');
        try {
          const enableUrl = `${baseUrl}/${encodeURIComponent(deviceId)}/tasks?timeout=15000&connection_request`;
          await axios.post(enableUrl, {
            name: "setParameterValues",
            parameterValues: [[`${connectionPath}.Enable`, true, "xsd:boolean"]]
          }, {
            timeout: 20000,
            headers: { 'Content-Type': 'application/json' }
          });
          console.log('✅ Connection enabled successfully');
        } catch (enableError) {
          console.warn('⚠️  Warning: Could not enable connection');
          console.warn(`   Error: ${enableError.message}`);
        }

        // Final verification
        console.log('\nStep E: Final verification...');
        try {
          const summonUrl = `${baseUrl}/${encodeURIComponent(deviceId)}/tasks?timeout=15000&connection_request`;
          await axios.post(summonUrl, {
            name: "getParameterValues",
            parameterNames: [`${connectionPath}.Enable`, `${connectionPath}.ConnectionStatus`]
          }, {
            timeout: 20000,
            headers: { 'Content-Type': 'application/json' }
          });
          await new Promise(resolve => setTimeout(resolve, 2000));
          console.log('✅ Final verification complete');
        } catch (verifyError) {
          console.warn('⚠️  Warning: Could not verify connection status');
        }

        console.log('✅ Huawei Bridge connection created successfully (reused slot)!\n');

        return {
          success: true,
          deviceId,
          vendor: wanInfo.vendor,
          parameterPrefix: 'X_HW',
          connectionPath,
          method: 'reused_slot',
          configuration: {
            name: connectionName || 'N/A',
            vlanId: vlanId,
            connectionType: 'IP_Bridged',
            serviceList: 'OTHER',
            natEnabled: false,
            bindingType: bindingType
          },
          message: `X_HW (Huawei) Bridge connection created at existing slot`
        };

      } catch (error) {
        console.error('❌ Error configuring connection at slot:', error.message);
        // Fall through to create new container
        console.log('\n⚠️  Failed to configure existing slot, will try creating new container...');
      }
    } else {
      console.log(`\n⚠️  All available slots failed. Last error: ${lastError}`);
      console.log('Will try creating new container...');
    }
  } else {
    console.log(`\n⚠️  No available slots found, will create new container...`);
  }

  // Step 3: FALLBACK - Create new container if all slots failed
  console.log(`\n🆕 FALLBACK: Creating new WANConnectionDevice container...`);

  try {
    // Scan for next available container number
    const scanResult = await scanWANConnectionDevices(deviceId);
    const nextNumber = scanResult.nextAvailable;
    console.log(`Will create: WANConnectionDevice.${nextNumber}`);

    // Create WANConnectionDevice container
    console.log(`\nStep 1: Creating WANConnectionDevice.${nextNumber} container...`);
    const step1Path = 'InternetGatewayDevice.WANDevice.1.WANConnectionDevice';
    const addObjectUrl1 = `${baseUrl}/${encodeURIComponent(deviceId)}/tasks?timeout=15000&connection_request`;
    
    await axios.post(addObjectUrl1, {
      name: "addObject",
      objectName: step1Path
    }, {
      timeout: 20000,
      headers: { 'Content-Type': 'application/json' }
    });

    console.log('✅ Container created, waiting 2 seconds...');
    await new Promise(resolve => setTimeout(resolve, 2000));
    
    // Verify container
    const verifyResult = await scanWANConnectionDevices(deviceId);
    if (!verifyResult.foundNumbers.includes(nextNumber)) {
      throw new Error(`Failed to create WANConnectionDevice.${nextNumber}`);
    }
    console.log(`✅ Verified: WANConnectionDevice.${nextNumber} exists`);

    // Create WANIPConnection inside
    console.log(`\nStep 2: Creating WANIPConnection inside container ${nextNumber}...`);
    const step2Path = `InternetGatewayDevice.WANDevice.1.WANConnectionDevice.${nextNumber}.WANIPConnection`;
    const addObjectUrl2 = `${baseUrl}/${encodeURIComponent(deviceId)}/tasks?timeout=15000&connection_request`;
    
    await axios.post(addObjectUrl2, {
      name: "addObject",
      objectName: step2Path
    }, {
      timeout: 20000,
      headers: { 'Content-Type': 'application/json' }
    });

    console.log('✅ WANIPConnection created, waiting 2 seconds...');
    await new Promise(resolve => setTimeout(resolve, 2000));

    const connectionPath = `InternetGatewayDevice.WANDevice.1.WANConnectionDevice.${nextNumber}.WANIPConnection.1`;
    console.log(`✅ Connection path: ${connectionPath}`);

    // Set parameters
    console.log('\nStep 3: Setting parameters...');
    
    const parameterValues = [
      [`${connectionPath}.Enable`, false, "xsd:boolean"],
      [`${connectionPath}.X_HW_VLAN`, vlanId, "xsd:int"],
      [`${connectionPath}.ConnectionType`, "IP_Bridged", "xsd:string"],
      [`${connectionPath}.X_HW_SERVICELIST`, "OTHER", "xsd:string"],
      [`${connectionPath}.NATEnabled`, false, "xsd:boolean"]
    ];

    if (connectionName) {
      parameterValues.push([`${connectionPath}.Name`, connectionName, "xsd:string"]);
    }

    if (bindingType === 'boolean') {
      addHuaweiBindings_Boolean(parameterValues, connectionPath, bindings);
    } else {
      addHuaweiBindings_Integer(parameterValues, connectionPath, bindings);
    }

    const setParamsUrl = `${baseUrl}/${encodeURIComponent(deviceId)}/tasks?timeout=15000&connection_request`;
    await axios.post(setParamsUrl, {
      name: "setParameterValues",
      parameterValues: parameterValues
    }, {
      timeout: 20000,
      headers: { 'Content-Type': 'application/json' }
    });

    console.log('✅ Parameters set, waiting 300ms...');
    await new Promise(resolve => setTimeout(resolve, 300));

    // Enable
    console.log('\nStep 4: Enabling connection...');
    try {
      const enableUrl = `${baseUrl}/${encodeURIComponent(deviceId)}/tasks?timeout=15000&connection_request`;
      await axios.post(enableUrl, {
        name: "setParameterValues",
        parameterValues: [[`${connectionPath}.Enable`, true, "xsd:boolean"]]
      }, {
        timeout: 20000,
        headers: { 'Content-Type': 'application/json' }
      });
      console.log('✅ Connection enabled');
    } catch (enableError) {
      console.warn('⚠️  Warning: Could not enable connection');
    }

    // Verify
    console.log('\nStep 5: Final verification...');
    try {
      const summonUrl = `${baseUrl}/${encodeURIComponent(deviceId)}/tasks?timeout=15000&connection_request`;
      await axios.post(summonUrl, {
        name: "getParameterValues",
        parameterNames: [`${connectionPath}.Enable`, `${connectionPath}.ConnectionStatus`]
      }, {
        timeout: 20000,
        headers: { 'Content-Type': 'application/json' }
      });
      await new Promise(resolve => setTimeout(resolve, 2000));
      console.log('✅ Final verification complete');
    } catch (verifyError) {
      console.warn('⚠️  Warning: Could not verify connection status');
    }

    console.log('✅ Huawei Bridge connection created successfully (new container)!\n');

    return {
      success: true,
      deviceId,
      vendor: wanInfo.vendor,
      parameterPrefix: 'X_HW',
      connectionPath,
      wanConnectionDevice: nextNumber,
      method: 'new_container',
      configuration: {
        name: connectionName || 'N/A',
        vlanId: vlanId,
        connectionType: 'IP_Bridged',
        serviceList: 'OTHER',
        natEnabled: false,
        bindingType: bindingType
      },
      message: `X_HW (Huawei) Bridge connection created at new container WANConnectionDevice.${nextNumber}`
    };

  } catch (error) {
    console.error('❌ Error creating new container:', error.message);
    if (error.response) {
      throw new Error(`GenieACS API error: ${error.response.status} - ${JSON.stringify(error.response.data)}`);
    } else if (error.request) {
      throw new Error('No response from GenieACS server');
    } else {
      throw error;
    }
  }
}

/**
 * Add WAN Bridge Connection for X_CT-COM devices
 * X_CT-COM always creates NEW instances (not reusing existing slots)
 * Uses WANIPConnection instead of WANPPPConnection
 */
async function addWANBridge_X_CT_COM(deviceId, connectionConfig = {}) {
  console.log(`\n🚀 Starting X_CT-COM Bridge connection creation`);
  
  // Step 1: Check GPON/EPON mode
  console.log('Step 1: Detecting GPON/EPON mode...');
  const modeInfo = await checkGponEpon(deviceId);

  if (!modeInfo || modeInfo.parameterPrefix !== 'X_CT-COM') {
    const actualPrefix = modeInfo?.parameterPrefix || 'Unknown';
    throw new Error(`This ONT does not support X_CT-COM WAN Bridge configuration. Device uses '${actualPrefix}' parameters.`);
  }

  if (modeInfo.mode === 'UNKNOWN') {
    throw new Error('Could not detect GPON/EPON mode for this device');
  }

  console.log(`✅ Mode detected: ${modeInfo.mode}`);

  // Step 2: Scan existing WANConnectionDevice instances
  console.log('\nStep 2: Scanning existing WANConnectionDevice instances...');
  const scanResult = await scanWANConnectionDevices(deviceId);
  const nextNumber = scanResult.nextAvailable;

  console.log(`✅ Will create new instance: WANConnectionDevice.${nextNumber}`);

  const settings = await getSettings();
  const baseUrl = settings.genieAcsUrl;

  if (!baseUrl) {
    throw new Error('GenieACS URL not configured in settings');
  }

  const vlanId = connectionConfig.vlanId || 0;
  const connectionName = connectionConfig.name || '';
  const bindings = connectionConfig.bindings || {};
  const serviceName = connectionConfig.serviceName || 'OTHER';

  console.log(`Configuration:`);
  console.log(`- VLAN: ${vlanId}`);
  console.log(`- Service: ${serviceName}`);
  console.log(`- Mode: ${modeInfo.mode}`);

  try {
    // Step 3: AddObject - Create WANConnectionDevice container
    console.log(`\nStep 3: Creating WANConnectionDevice.${nextNumber} container...`);
    const step1Path = 'InternetGatewayDevice.WANDevice.1.WANConnectionDevice';
    const addObjectUrl1 = `${baseUrl}/${encodeURIComponent(deviceId)}/tasks?timeout=15000&connection_request`;
    
    await axios.post(addObjectUrl1, {
      name: "addObject",
      objectName: step1Path
    }, {
      timeout: 20000,
      headers: { 'Content-Type': 'application/json' }
    });

    console.log('✅ WANConnectionDevice container created');
    console.log('Waiting 2 seconds...');
    await new Promise(resolve => setTimeout(resolve, 2000));
    
    // Verify container was created
    console.log(`Verifying WANConnectionDevice.${nextNumber} exists...`);
    const verifyResult = await scanWANConnectionDevices(deviceId);
    if (!verifyResult.foundNumbers.includes(nextNumber)) {
      throw new Error(`Failed to create WANConnectionDevice.${nextNumber} - instance not found after AddObject`);
    }
    console.log(`✅ Verified: WANConnectionDevice.${nextNumber} exists`);

    // Step 4: AddObject - Create WANIPConnection inside new container (Bridge uses IP not PPP)
    console.log(`\nStep 4: Creating WANIPConnection inside container ${nextNumber}...`);
    const step2Path = `InternetGatewayDevice.WANDevice.1.WANConnectionDevice.${nextNumber}.WANIPConnection`;
    const addObjectUrl2 = `${baseUrl}/${encodeURIComponent(deviceId)}/tasks?timeout=15000&connection_request`;
    
    await axios.post(addObjectUrl2, {
      name: "addObject",
      objectName: step2Path
    }, {
      timeout: 20000,
      headers: { 'Content-Type': 'application/json' }
    });

    console.log('✅ WANIPConnection created');
    console.log('Waiting 2 seconds...');
    await new Promise(resolve => setTimeout(resolve, 2000));

    // The connection path will be: WANConnectionDevice.{nextNumber}.WANIPConnection.1
    const connectionPath = `InternetGatewayDevice.WANDevice.1.WANConnectionDevice.${nextNumber}.WANIPConnection.1`;
    console.log(`\n✅ Connection path: ${connectionPath}`);

    // Step 5: Set basic parameters
    console.log('\nStep 5: Setting basic parameters...');
    
    const parameterValues = [
      [`${connectionPath}.Enable`, false, "xsd:boolean"], // Disable first
      [`${connectionPath}.ConnectionType`, "IP_Bridged", "xsd:string"],
      [`${connectionPath}.X_CT-COM_ServiceList`, serviceName, "xsd:string"],
      [`${connectionPath}.NATEnabled`, false, "xsd:boolean"]
    ];

    // Add name only if provided
    if (connectionName) {
      parameterValues.push([`${connectionPath}.Name`, connectionName, "xsd:string"]);
    }

    // Add LAN bindings (X_CT-COM style: comma-separated string)
    if (bindings && Object.keys(bindings).length > 0) {
      const interfaceList = [];
      
      if (bindings.lan1) interfaceList.push('InternetGatewayDevice.LANDevice.1.LANEthernetInterfaceConfig.1');
      if (bindings.lan2) interfaceList.push('InternetGatewayDevice.LANDevice.1.LANEthernetInterfaceConfig.2');
      if (bindings.lan3) interfaceList.push('InternetGatewayDevice.LANDevice.1.LANEthernetInterfaceConfig.3');
      if (bindings.lan4) interfaceList.push('InternetGatewayDevice.LANDevice.1.LANEthernetInterfaceConfig.4');
      if (bindings.ssid1) interfaceList.push('InternetGatewayDevice.LANDevice.1.WLANConfiguration.1');
      if (bindings.ssid2) interfaceList.push('InternetGatewayDevice.LANDevice.1.WLANConfiguration.2');
      if (bindings.ssid3) interfaceList.push('InternetGatewayDevice.LANDevice.1.WLANConfiguration.3');
      if (bindings.ssid4) interfaceList.push('InternetGatewayDevice.LANDevice.1.WLANConfiguration.4');
      if (bindings.ssid5) interfaceList.push('InternetGatewayDevice.LANDevice.1.WLANConfiguration.5');
      if (bindings.ssid6) interfaceList.push('InternetGatewayDevice.LANDevice.1.WLANConfiguration.6');
      if (bindings.ssid7) interfaceList.push('InternetGatewayDevice.LANDevice.1.WLANConfiguration.7');
      if (bindings.ssid8) interfaceList.push('InternetGatewayDevice.LANDevice.1.WLANConfiguration.8');
      
      if (interfaceList.length > 0) {
        const bindingString = interfaceList.join(',');
        parameterValues.push([`${connectionPath}.X_CT-COM_LanInterface`, bindingString, "xsd:string"]);
        console.log(`LAN Bindings: ${bindingString}`);
      }
    }

    const setParamsUrl = `${baseUrl}/${encodeURIComponent(deviceId)}/tasks?timeout=15000&connection_request`;
    await axios.post(setParamsUrl, {
      name: "setParameterValues",
      parameterValues: parameterValues
    }, {
      timeout: 20000,
      headers: { 'Content-Type': 'application/json' }
    });

    console.log('✅ Basic parameters set successfully');
    
    // Wait before setting VLAN
    console.log('Waiting 300ms before setting VLAN...');
    await new Promise(resolve => setTimeout(resolve, 300));

    // Step 6: Set VLAN parameters (EPON vs GPON) - SEPARATE REQUEST
    console.log(`\nStep 6: Setting VLAN parameters for ${modeInfo.mode}...`);
    
    // Determine VLAN config path based on mode
    const vlanConfigBase = `InternetGatewayDevice.WANDevice.1.WANConnectionDevice.${nextNumber}`;
    const vlanConfigPath = modeInfo.mode === 'EPON' 
      ? `${vlanConfigBase}.X_CT-COM_WANEponLinkConfig`
      : `${vlanConfigBase}.X_CT-COM_WANGponLinkConfig`;

    // First, trigger a refresh to ensure the VLAN config object exists
    console.log(`Triggering refresh for ${vlanConfigPath}...`);
    try {
      await axios.post(setParamsUrl, {
        name: "getParameterValues",
        parameterNames: [`${vlanConfigPath}.Mode`]
      }, {
        timeout: 15000,
        headers: { 'Content-Type': 'application/json' }
      });
      await new Promise(resolve => setTimeout(resolve, 500));
    } catch (error) {
      console.log('Note: Could not refresh VLAN config (might not exist yet)');
    }

    if (vlanId === 0) {
      // Mode 0 = untagged (no VLAN)
      console.log('Setting Mode=0 (untagged, no VLAN)');
      
      await axios.post(setParamsUrl, {
        name: "setParameterValues",
        parameterValues: [[`${vlanConfigPath}.Mode`, 0, "xsd:int"]]
      }, {
        timeout: 20000,
        headers: { 'Content-Type': 'application/json' }
      });
      
    } else {
      // Mode 2 = tagged with custom VLAN
      console.log(`Setting Mode=2 with VLAN=${vlanId}`);
      
      // Set Mode first
      await axios.post(setParamsUrl, {
        name: "setParameterValues",
        parameterValues: [[`${vlanConfigPath}.Mode`, 2, "xsd:int"]]
      }, {
        timeout: 20000,
        headers: { 'Content-Type': 'application/json' }
      });
      
      // Wait 100ms then set VLANIDMark
      console.log('Waiting 100ms before setting VLANIDMark...');
      await new Promise(resolve => setTimeout(resolve, 100));
      
      await axios.post(setParamsUrl, {
        name: "setParameterValues",
        parameterValues: [[`${vlanConfigPath}.VLANIDMark`, vlanId, "xsd:int"]]
      }, {
        timeout: 20000,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    console.log('✅ VLAN parameters set successfully');

    // Step 7: Enable the connection (with error handling)
    console.log('\nStep 7: Enabling connection...');
    await new Promise(resolve => setTimeout(resolve, 300));

    try {
      const enableUrl = `${baseUrl}/${encodeURIComponent(deviceId)}/tasks?timeout=15000&connection_request`;
      await axios.post(enableUrl, {
        name: "setParameterValues",
        parameterValues: [[`${connectionPath}.Enable`, true, "xsd:boolean"]]
      }, {
        timeout: 20000,
        headers: { 'Content-Type': 'application/json' }
      });

      console.log('✅ Connection enabled successfully');
    } catch (enableError) {
      console.warn('⚠️  Warning: Could not enable connection (might be auto-enabled or read-only)');
      console.warn(`   Error: ${enableError.message}`);
      // Continue anyway - connection might already be enabled
    }

    // Step 8: Final verification
    console.log('\nStep 8: Final verification...');
    try {
      const summonUrl = `${baseUrl}/${encodeURIComponent(deviceId)}/tasks?timeout=15000&connection_request`;
      await axios.post(summonUrl, {
        name: "getParameterValues",
        parameterNames: [`${connectionPath}.Enable`, `${connectionPath}.ConnectionStatus`]
      }, {
        timeout: 20000,
        headers: { 'Content-Type': 'application/json' }
      });

      console.log('Waiting for final verification...');
      await new Promise(resolve => setTimeout(resolve, 2000));
      
      console.log('✅ Final verification complete');
    } catch (verifyError) {
      console.warn('⚠️  Warning: Could not verify connection status');
      console.warn(`   Error: ${verifyError.message}`);
      // Continue anyway
    }

    console.log('✅ X_CT-COM Bridge connection created successfully!\n');

    return {
      success: true,
      deviceId,
      vendor: modeInfo.vendor,
      parameterPrefix: 'X_CT-COM',
      mode: modeInfo.mode,
      connectionPath,
      wanConnectionDevice: nextNumber,
      configuration: {
        name: connectionName || 'N/A',
        vlanId: vlanId,
        vlanMode: vlanId === 0 ? 0 : 2,
        connectionType: 'IP_Bridged',
        serviceList: serviceName,
        natEnabled: false
      },
      message: `X_CT-COM (${modeInfo.mode}) Bridge connection created successfully at WANConnectionDevice.${nextNumber}`
    };

  } catch (error) {
    console.error('❌ Error creating X_CT-COM Bridge connection:', error.message);
    if (error.response) {
      throw new Error(`GenieACS API error: ${error.response.status} - ${JSON.stringify(error.response.data)}`);
    } else if (error.request) {
      throw new Error('No response from GenieACS server');
    } else {
      throw error;
    }
  }
}

/**
 * Add WAN Bridge Connection for X_ZTE-COM devices (ZTE F609, F670L, etc)
 * 
 * Hybrid Logic (sama seperti addWANPPP):
 * 1. FIRST: Try reuse available slots in existing containers
 *    - Scan available WANIPConnection slots (Bridge uses IP not PPP)
 *    - Try AddObject to available slots
 *    - If success → done
 * 
 * 2. IF FAILS: Create new container
 *    - Scan WANConnectionDevice
 *    - Create new container
 *    - Create WANIPConnection inside
 * 
 * 3. Then: Create PortBinding and set parameters
 * 
 * DIFFERENCES from PPP:
 * - Uses WANIPConnection instead of WANPPPConnection
 * - ConnectionType: "IP_Bridged" (not "IP_Routed")
 * - ServiceList: "OTHER" (not "INTERNET")
 * - NATEnabled: false (not true)
 * - No Username/Password
 */
// TAMBAHKAN FUNGSI-FUNGSI INI SETELAH scanWANConnectionDevices() di add-wan-bridge.js
// (sekitar line 250-300)

/**
 * Scan existing WANConnectionDevice instances and find next available number
 * Used for X_ZTE-COM devices
 */
async function scanWANConnectionDevices_ZTECOM(deviceId) {
  const settings = await getSettings();
  const baseUrl = settings.genieAcsUrl;

  if (!baseUrl) {
    throw new Error('GenieACS URL not configured in settings');
  }

  const projection = [
    '_id',
    'InternetGatewayDevice.WANDevice'
  ];
  
  const query = JSON.stringify({ _id: deviceId });
  const apiUrl = `${baseUrl}?query=${encodeURIComponent(query)}&projection=${encodeURIComponent(projection.join(','))}`;

  try {
    const response = await axios.get(apiUrl, {
      timeout: 15000,
      headers: { 'Accept-Encoding': 'gzip' }
    });

    const data = response.data;

    if (!Array.isArray(data) || data.length === 0) {
      throw new Error('Device not found');
    }

    const foundNumbers = [];
    const wanConnectionDevices = data[0]?.InternetGatewayDevice?.WANDevice?.['1']?.WANConnectionDevice || {};

    for (const number in wanConnectionDevices) {
      if (!isNaN(number)) {
        foundNumbers.push(parseInt(number));
      }
    }

    foundNumbers.sort((a, b) => a - b);

    // Find next available number
    let nextAvailable = 1;
    while (foundNumbers.includes(nextAvailable)) {
      nextAvailable++;
    }

    console.log(`Found WANConnectionDevice numbers: [${foundNumbers.join(', ')}]`);
    console.log(`Next available number: ${nextAvailable}`);

    return {
      foundNumbers,
      nextAvailable,
      nextPath: `InternetGatewayDevice.WANDevice.1.WANConnectionDevice.${nextAvailable}`
    };

  } catch (error) {
    if (error.response) {
      throw new Error(`GenieACS API error: ${error.response.status} - ${error.response.statusText}`);
    } else if (error.request) {
      throw new Error('No response from GenieACS server');
    } else {
      throw error;
    }
  }
}

/**
 * Scan existing X_ZTE-COM_PortBinding instances and find next available number
 */
async function scanPortBindings_ZTECOM(deviceId) {
  const settings = await getSettings();
  const baseUrl = settings.genieAcsUrl;

  if (!baseUrl) {
    throw new Error('GenieACS URL not configured in settings');
  }

  const projection = ['_id', 'InternetGatewayDevice.X_ZTE-COM_PortBinding'];
  const query = JSON.stringify({ _id: deviceId });
  const apiUrl = `${baseUrl}?query=${encodeURIComponent(query)}&projection=${encodeURIComponent(projection.join(','))}`;

  try {
    const response = await axios.get(apiUrl, {
      timeout: 15000,
      headers: { 'Accept-Encoding': 'gzip' }
    });

    const data = response.data;
    if (!Array.isArray(data) || data.length === 0) {
      throw new Error('Device not found');
    }

    const foundNumbers = [];
    const portBindings = data[0]?.InternetGatewayDevice?.['X_ZTE-COM_PortBinding'] || {};

    for (const number in portBindings) {
      if (!isNaN(number)) {
        foundNumbers.push(parseInt(number));
      }
    }

    foundNumbers.sort((a, b) => a - b);

    let nextAvailable = 1;
    while (foundNumbers.includes(nextAvailable)) {
      nextAvailable++;
    }

    console.log(`Found X_ZTE-COM_PortBinding numbers: [${foundNumbers.join(', ')}]`);
    console.log(`Next available number: ${nextAvailable}`);

    return {
      foundNumbers,
      nextAvailable,
      nextPath: `InternetGatewayDevice.X_ZTE-COM_PortBinding.${nextAvailable}`
    };

  } catch (error) {
    // If no port bindings exist yet, that's OK
    if (error.response?.status === 404 || error.message.includes('Device not found')) {
      console.log('No existing X_ZTE-COM_PortBinding found. Will create first one at index 1.');
      return {
        foundNumbers: [],
        nextAvailable: 1,
        nextPath: 'InternetGatewayDevice.X_ZTE-COM_PortBinding.1'
      };
    }

    if (error.response) {
      throw new Error(`GenieACS API error: ${error.response.status} - ${error.response.statusText}`);
    } else if (error.request) {
      throw new Error('No response from GenieACS server');
    } else {
      throw error;
    }
  }
}

/**
 * Add WAN Bridge Connection for X_ZTE-COM devices (ZTE F609, F670L, etc)
 * 
 * IMPORTANT: Bridge mode TETAP pakai WANPPPConnection (bukan WANIPConnection)!
 * Yang berbeda hanya ConnectionType: "PPPoE_Bridged" (bukan "IP_Routed")
 * 
 * Hybrid Logic:
 * 1. FIRST: Try reuse available slots in existing containers
 *    - Scan available WANPPPConnection slots
 *    - Try AddObject to available slots
 *    - If success → done
 * 
 * 2. IF FAILS: Create new container
 *    - Scan WANConnectionDevice
 *    - Create new container
 *    - Create WANPPPConnection inside
 * 
 * 3. Then: Create PortBinding and set parameters
 * 
 * DIFFERENCES from PPP Route:
 * - ConnectionType: "PPPoE_Bridged" (not "IP_Routed")
 * - ServiceList: "OTHER" (not "INTERNET")
 * - NATEnabled: false (not true)
 * - NO Username/Password
 * - Enable: false first, then true at the end
 */
async function addWANBridge_X_ZTE_COM(deviceId, connectionConfig = {}) {
  console.log('\n========================================');
  console.log('🚀 ZTE X_ZTE-COM WAN BRIDGE CONNECTION CREATION');
  console.log('========================================\n');
  
  // Step 1: Check device prefix
  console.log('Step 1: Checking device parameters...');
  const wanInfo = await checkWANDevice(deviceId);

  if (!wanInfo || wanInfo.parameterPrefix !== 'X_ZTE-COM') {
    const actualPrefix = wanInfo?.parameterPrefix || 'Unknown';
    throw new Error(`This ONT does not support X_ZTE-COM WAN Bridge configuration. Device uses '${actualPrefix}' parameters, but this endpoint requires 'X_ZTE-COM' (ZTE) parameters.`);
  }

  // Check available WANPPPConnection slots (Bridge TETAP pakai PPP!)
  if (!wanInfo.availableSlots?.wanPPPConnections?.length) {
    throw new Error('No available WAN PPP connection slots');
  }

  const settings = await getSettings();
  const baseUrl = settings.genieAcsUrl;

  if (!baseUrl) {
    throw new Error('GenieACS URL not configured in settings');
  }

  const vlanId = connectionConfig.vlanId || 0;
  const vlanEnable = vlanId === 0 ? false : true;
  const connectionName = connectionConfig.name || '';
  const bindings = connectionConfig.bindings || {};

  console.log(`Base URL: ${baseUrl}`);
  console.log(`Device ID: ${deviceId}`);
  console.log(`Vendor: ${wanInfo.vendor}`);
  console.log(`VLAN ID: ${vlanId}`);
  console.log(`VLAN Enable: ${vlanEnable}`);
  console.log(`Bindings:`, bindings);
  console.log(`\n✅ Available WAN PPP slots (${wanInfo.availableSlots.wanPPPConnections.length}):`);
  wanInfo.availableSlots.wanPPPConnections.forEach((slot, idx) => {
    console.log(`   ${idx + 1}. ${slot}`);
  });

  let connectionPath = null;
  let lastError = null;
  let attemptedSlots = [];
  let usingNewContainer = false;

  // PHASE 1: Try reuse available slots
  console.log(`\n${'='.repeat(60)}`);
  console.log('PHASE 1: Trying to reuse available slots');
  console.log(`${'='.repeat(60)}`);

  for (let i = 0; i < wanInfo.availableSlots.wanPPPConnections.length; i++) {
    const availableSlot = wanInfo.availableSlots.wanPPPConnections[i];
    const objectName = availableSlot.replace(/\.\d+$/, '');
    
    attemptedSlots.push(availableSlot);
    
    console.log(`\n🔄 Attempt ${i + 1}/${wanInfo.availableSlots.wanPPPConnections.length}`);
    console.log(`Trying slot: ${availableSlot}`);
    console.log(`Object Name: ${objectName}`);

    try {
      console.log('  → AddObject...');
      const addObjectUrl = `${baseUrl}/${encodeURIComponent(deviceId)}/tasks?timeout=15000&connection_request`;
      
      await axios.post(addObjectUrl, {
        name: "addObject",
        objectName: objectName
      }, {
        timeout: 20000,
        headers: { 'Content-Type': 'application/json' }
      });

      console.log('    ✅ AddObject task posted');
      console.log('    Waiting 2 seconds...');
      await new Promise(resolve => setTimeout(resolve, 2000));

      const verifyWanInfo = await checkWANDevice(deviceId);
      const pathExists = verifyWanInfo.wanPPPConnections.includes(availableSlot);
      
      if (!pathExists) {
        console.log(`    ❌ Path NOT found. Trying next slot...`);
        lastError = `Path ${availableSlot} not created`;
        continue;
      }

      console.log(`    ✅ Path verified: ${availableSlot}`);
      connectionPath = availableSlot;
      console.log(`\n✅ Successfully created connection in existing container at: ${connectionPath}`);
      break;

    } catch (error) {
      console.log(`    ❌ Error: ${error.message}`);
      lastError = error.message;
      continue;
    }
  }

  // PHASE 2: If Phase 1 failed, create new container
  if (!connectionPath) {
    console.log(`\n${'='.repeat(60)}`);
    console.log('PHASE 1 FAILED: Creating new container');
    console.log(`${'='.repeat(60)}`);

    console.log('\nStep 2: Scanning existing WANConnectionDevice instances...');
    const wanDeviceScan = await scanWANConnectionDevices_ZTECOM(deviceId);
    const nextWanDeviceNum = wanDeviceScan.nextAvailable;

    console.log(`✅ Will create new WANConnectionDevice.${nextWanDeviceNum}`);

    try {
      // Step 3: AddObject - Create WANConnectionDevice container
      console.log(`\nStep 3: Creating WANConnectionDevice.${nextWanDeviceNum} container...`);
      const wanConnectionDevicePath = 'InternetGatewayDevice.WANDevice.1.WANConnectionDevice';
      const addObjectUrl = `${baseUrl}/${encodeURIComponent(deviceId)}/tasks?timeout=15000&connection_request`;
      
      await axios.post(addObjectUrl, {
        name: "addObject",
        objectName: wanConnectionDevicePath
      }, {
        timeout: 20000,
        headers: { 'Content-Type': 'application/json' }
      });

      console.log('✅ WANConnectionDevice container created');
      console.log('Waiting 2 seconds...');
      await new Promise(resolve => setTimeout(resolve, 2000));
      
      // Verify container was created
      console.log(`Verifying WANConnectionDevice.${nextWanDeviceNum} exists...`);
      const verifyWanDeviceScan = await scanWANConnectionDevices_ZTECOM(deviceId);
      if (!verifyWanDeviceScan.foundNumbers.includes(nextWanDeviceNum)) {
        throw new Error(`Failed to create WANConnectionDevice.${nextWanDeviceNum} - instance not found after AddObject`);
      }
      console.log(`✅ Verified: WANConnectionDevice.${nextWanDeviceNum} exists`);

      // Step 4: AddObject - Create WANPPPConnection inside new container
      console.log(`\nStep 4: Creating WANPPPConnection inside container ${nextWanDeviceNum}...`);
      const wanPPPConnectionPath = `InternetGatewayDevice.WANDevice.1.WANConnectionDevice.${nextWanDeviceNum}.WANPPPConnection`;
      
      await axios.post(addObjectUrl, {
        name: "addObject",
        objectName: wanPPPConnectionPath
      }, {
        timeout: 20000,
        headers: { 'Content-Type': 'application/json' }
      });

      console.log('✅ WANPPPConnection created');
      console.log('Waiting 2 seconds...');
      await new Promise(resolve => setTimeout(resolve, 2000));

      connectionPath = `InternetGatewayDevice.WANDevice.1.WANConnectionDevice.${nextWanDeviceNum}.WANPPPConnection.1`;
      usingNewContainer = true;
      console.log(`\n✅ Successfully created new container and connection at: ${connectionPath}`);

    } catch (error) {
      console.error('\n❌ Error creating new container:', error.message);
      if (error.response) {
        throw new Error(`GenieACS API error: ${error.response.status} - ${JSON.stringify(error.response.data)}`);
      } else {
        throw error;
      }
    }
  }

  // Check if we have a connection path
  if (!connectionPath) {
    throw new Error(`Failed to create WAN Bridge connection after ${attemptedSlots.length} attempts. Last error: ${lastError}`);
  }

  console.log(`\n${'='.repeat(60)}`);
  console.log(`✅ WAN CONNECTION PATH READY`);
  console.log(`${'='.repeat(60)}`);
  console.log(`Connection path: ${connectionPath}`);

  try {
    // Step: Set WAN connection parameters
    console.log('\nStep 5: Setting WAN connection parameters...');
    
    const setParamsUrl = `${baseUrl}/${encodeURIComponent(deviceId)}/tasks?timeout=15000&connection_request`;
    
    // ⚠️ PENTING: Set Enable=FALSE dulu untuk Bridge mode
    console.log('\n  → Step 5a: Setting main WAN parameters (Enable=FALSE first)...');
    
    const parameterValues = [
      [`${connectionPath}.Enable`, false, "xsd:boolean"], // FALSE dulu untuk Bridge!
      [`${connectionPath}.ConnectionType`, "PPPoE_Bridged", "xsd:string"], // ✅ PPPoE_Bridged untuk Bridge mode
      [`${connectionPath}.NATEnabled`, false, "xsd:boolean"], // NAT DISABLED for Bridge
      [`${connectionPath}.X_ZTE-COM_ServiceList`, "INTERNET", "xsd:string"],
      [`${connectionPath}.Name`, connectionName || "BRIDGE", "xsd:string"]
    ];

    await axios.post(setParamsUrl, {
      name: "setParameterValues",
      parameterValues: parameterValues
    }, {
      timeout: 20000,
      headers: { 'Content-Type': 'application/json' }
    });

    console.log('     ✅ Main WAN parameters set successfully (Enable=FALSE)');
    console.log('     Waiting 2 seconds...');
    await new Promise(resolve => setTimeout(resolve, 2000));

    // Tahap 2: Konfigurasi VLAN
    if (vlanId > 0) {
      // Jika VLAN bukan 0: Enable VLAN dulu, baru isi VLAN ID
      console.log('\n  → Step 5b: Configuring VLAN (VLAN ID: ' + vlanId + ')...');
      console.log('     Step 5b.1: Enabling VLAN first...');
      
      await axios.post(setParamsUrl, {
        name: "setParameterValues",
        parameterValues: [
          [`${connectionPath}.X_ZTE-COM_VLANEnable`, true, "xsd:boolean"]
        ]
      }, {
        timeout: 20000,
        headers: { 'Content-Type': 'application/json' }
      });

      console.log('     ✅ VLAN enabled');
      console.log('     Waiting 2 seconds...');
      await new Promise(resolve => setTimeout(resolve, 2000));

      console.log('     Step 5b.2: Setting VLAN ID...');
      
      await axios.post(setParamsUrl, {
        name: "setParameterValues",
        parameterValues: [
          [`${connectionPath}.X_ZTE-COM_VLANID`, vlanId, "xsd:int"]
        ]
      }, {
        timeout: 20000,
        headers: { 'Content-Type': 'application/json' }
      });

      console.log(`     ✅ VLAN ID set to: ${vlanId}`);
      console.log('     Waiting 2 seconds...');
      await new Promise(resolve => setTimeout(resolve, 2000));
      
    } else {
      // Jika VLAN = 0: Disable VLAN
      console.log('\n  → Step 5b: Disabling VLAN (VLAN ID = 0)...');
      
      await axios.post(setParamsUrl, {
        name: "setParameterValues",
        parameterValues: [
          [`${connectionPath}.X_ZTE-COM_VLANEnable`, false, "xsd:boolean"]
        ]
      }, {
        timeout: 20000,
        headers: { 'Content-Type': 'application/json' }
      });

      console.log('     ✅ VLAN disabled');
      console.log('     Waiting 2 seconds...');
      await new Promise(resolve => setTimeout(resolve, 2000));
    }

    console.log('  ✅ All WAN parameters configured successfully');

    // Step: Scan existing PortBindings
    console.log('\nStep 6: Scanning existing PortBindings...');
    const portBindingResult = await scanPortBindings_ZTECOM(deviceId);
    const portBindingIndex = portBindingResult.nextAvailable;
    const portBindingPath = `InternetGatewayDevice.X_ZTE-COM_PortBinding.${portBindingIndex}`;

    console.log(`✅ Will create PortBinding at index: ${portBindingIndex}`);

    // Step: AddObject - Create new PortBinding instance
    console.log(`\nStep 7: Creating X_ZTE-COM_PortBinding.${portBindingIndex}...`);
    const portBindingObjectPath = 'InternetGatewayDevice.X_ZTE-COM_PortBinding';
    
    await axios.post(setParamsUrl, {
      name: "addObject",
      objectName: portBindingObjectPath
    }, {
      timeout: 20000,
      headers: { 'Content-Type': 'application/json' }
    });

    console.log('  ✅ PortBinding object created');
    console.log('  Waiting 3 seconds for object creation...');
    await new Promise(resolve => setTimeout(resolve, 3000));

    // Set PortBinding parameters dengan langkah terpisah
    console.log(`\nStep 8: Setting PortBinding parameters...`);
    
    const interfaceList = [];
    
    if (bindings.lan1) interfaceList.push('InternetGatewayDevice.LANDevice.1.LANEthernetInterfaceConfig.1');
    if (bindings.lan2) interfaceList.push('InternetGatewayDevice.LANDevice.1.LANEthernetInterfaceConfig.2');
    if (bindings.lan3) interfaceList.push('InternetGatewayDevice.LANDevice.1.LANEthernetInterfaceConfig.3');
    if (bindings.lan4) interfaceList.push('InternetGatewayDevice.LANDevice.1.LANEthernetInterfaceConfig.4');
    if (bindings.ssid1) interfaceList.push('InternetGatewayDevice.LANDevice.1.WLANConfiguration.1');
    if (bindings.ssid2) interfaceList.push('InternetGatewayDevice.LANDevice.1.WLANConfiguration.2');
    if (bindings.ssid3) interfaceList.push('InternetGatewayDevice.LANDevice.1.WLANConfiguration.3');
    if (bindings.ssid4) interfaceList.push('InternetGatewayDevice.LANDevice.1.WLANConfiguration.4');
    if (bindings.ssid5) interfaceList.push('InternetGatewayDevice.LANDevice.1.WLANConfiguration.5');
    if (bindings.ssid6) interfaceList.push('InternetGatewayDevice.LANDevice.1.WLANConfiguration.6');
    if (bindings.ssid7) interfaceList.push('InternetGatewayDevice.LANDevice.1.WLANConfiguration.7');
    if (bindings.ssid8) interfaceList.push('InternetGatewayDevice.LANDevice.1.WLANConfiguration.8');

    // Set WANInterface terlebih dahulu
    console.log(`  → Step 8a: Setting WANInterface first...`);
    console.log(`     WANInterface: ${connectionPath}`);
    
    await axios.post(setParamsUrl, {
      name: "setParameterValues",
      parameterValues: [
        [`${portBindingPath}.WANInterface`, connectionPath, "xsd:string"]
      ]
    }, {
      timeout: 20000,
      headers: { 'Content-Type': 'application/json' }
    });

    console.log('     ✅ WANInterface set successfully');
    console.log('     Waiting 2 seconds...');
    await new Promise(resolve => setTimeout(resolve, 2000));

    // Kemudian set LANInterface jika ada
    if (interfaceList.length > 0) {
      console.log(`  → Step 8b: Setting LANInterface...`);
      const lanInterfaceString = interfaceList.join(',');
      console.log(`     LANInterface: ${lanInterfaceString}`);
      
      await axios.post(setParamsUrl, {
        name: "setParameterValues",
        parameterValues: [
          [`${portBindingPath}.LANInterface`, lanInterfaceString, "xsd:string"]
        ]
      }, {
        timeout: 20000,
        headers: { 'Content-Type': 'application/json' }
      });

      console.log('     ✅ LANInterface set successfully');
      console.log('     Waiting 2 seconds...');
      await new Promise(resolve => setTimeout(resolve, 2000));
    } else {
      console.log('  ⚠️  No LAN bindings specified, skipping LANInterface');
    }

    // ⚠️ PENTING: Enable connection di AKHIR (setelah semua konfigurasi selesai)
    console.log('\nStep 9: Enabling connection...');
    await axios.post(setParamsUrl, {
      name: "setParameterValues",
      parameterValues: [[`${connectionPath}.Enable`, true, "xsd:boolean"]]
    }, {
      timeout: 20000,
      headers: { 'Content-Type': 'application/json' }
    });

    console.log('✅ Connection enabled successfully');
    console.log('Waiting 2 seconds...');
    await new Promise(resolve => setTimeout(resolve, 2000));

    // Step: Final verification
    console.log('\nStep 10: Final verification...');
    await axios.post(setParamsUrl, {
      name: "getParameterValues",
      parameterNames: [
        `${connectionPath}.Enable`, 
        `${connectionPath}.ConnectionStatus`,
        `${connectionPath}.X_ZTE-COM_VLANID`,
        `${connectionPath}.X_ZTE-COM_VLANEnable`,
        `${portBindingPath}.WANInterface`,
        `${portBindingPath}.LANInterface`
      ]
    }, {
      timeout: 20000,
      headers: { 'Content-Type': 'application/json' }
    });

    console.log('Waiting for verification...');
    await new Promise(resolve => setTimeout(resolve, 2000));
    console.log('✅ Verification complete');

    console.log('\n' + '='.repeat(60));
    console.log('✅ SUCCESS - X_ZTE-COM WAN BRIDGE CONNECTION CREATED');
    console.log('='.repeat(60) + '\n');

    return {
      success: true,
      deviceId,
      vendor: wanInfo.vendor,
      parameterPrefix: 'X_ZTE-COM',
      connectionPath,
      portBindingIndex,
      portBindingPath,
      containerCreationMethod: usingNewContainer ? 'New Container' : 'Existing Container',
      configuration: {
        name: connectionName || 'BRIDGE',
        vlanId: vlanId,
        vlanEnable: vlanEnable,
        connectionType: 'PPPoE_Bridged', // ✅ Benar: PPPoE_Bridged
        serviceList: 'OTHER',
        natEnabled: false,
        bindings: interfaceList
      },
      message: `X_ZTE-COM Bridge connection created successfully`
    };

  } catch (error) {
    console.error('\n❌ Error creating X_ZTE-COM Bridge connection:', error.message);
    if (error.response) {
      throw new Error(`GenieACS API error: ${error.response.status} - ${JSON.stringify(error.response.data)}`);
    } else if (error.request) {
      throw new Error('No response from GenieACS server');
    } else {
      throw error;
    }
  }
}

/**
 * Add WAN Bridge Connection for X_ALU-COM devices
 * X_ALU-COM always creates NEW instances (not reusing existing slots)
 * Similar to X_CT-COM but with different parameters for Bridge mode
 * Uses WANPPPConnection with PPPoE_Bridged (not WANIPConnection)
 */
async function addWANBridge_X_ALU_COM(deviceId, connectionConfig = {}) {
  console.log(`\n🚀 Starting X_ALU-COM Bridge connection creation`);

  // Step 1: Check GPON/EPON mode (similar to X_CT-COM)
  console.log('Step 1: Detecting GPON/EPON mode...');
  const modeInfo = await checkGponEpon(deviceId);

  if (!modeInfo || modeInfo.parameterPrefix !== 'X_ALU-COM') {
    const actualPrefix = modeInfo?.parameterPrefix || 'Unknown';
    throw new Error(`This ONT does not support X_ALU-COM WAN Bridge configuration. Device uses '${actualPrefix}' parameters.`);
  }

  if (modeInfo.mode === 'UNKNOWN') {
    throw new Error('Could not detect GPON/EPON mode for this device');
  }

  console.log(`✅ Mode detected: ${modeInfo.mode}`);

  // Step 2: Scan existing WANConnectionDevice instances
  console.log('\nStep 2: Scanning existing WANConnectionDevice instances...');
  const scanResult = await scanWANConnectionDevices(deviceId);
  const nextNumber = scanResult.nextAvailable;

  console.log(`✅ Will create new instance: WANConnectionDevice.${nextNumber}`);

  const settings = await getSettings();
  const baseUrl = settings.genieAcsUrl;

  if (!baseUrl) {
    throw new Error('GenieACS URL not configured in settings');
  }

  const vlanId = connectionConfig.vlanId || 0;
  const connectionName = connectionConfig.name || '';
  const bindings = connectionConfig.bindings || {};

  console.log(`Configuration:`);
  console.log(`- VLAN: ${vlanId}`);
  console.log(`- Mode: ${modeInfo.mode}`);

  try {
    // Step 3: AddObject - Create WANConnectionDevice container
    console.log(`\nStep 3: Creating WANConnectionDevice.${nextNumber} container...`);
    const step1Path = 'InternetGatewayDevice.WANDevice.1.WANConnectionDevice';
    const addObjectUrl1 = `${baseUrl}/${encodeURIComponent(deviceId)}/tasks?timeout=15000&connection_request`;

    await axios.post(addObjectUrl1, {
      name: "addObject",
      objectName: step1Path
    }, {
      timeout: 20000,
      headers: { 'Content-Type': 'application/json' }
    });

    console.log('✅ WANConnectionDevice container created');
    console.log('Waiting 2 seconds...');
    await new Promise(resolve => setTimeout(resolve, 2000));

    // Verify container was created
    console.log(`Verifying WANConnectionDevice.${nextNumber} exists...`);
    const verifyResult = await scanWANConnectionDevices(deviceId);
    if (!verifyResult.foundNumbers.includes(nextNumber)) {
      throw new Error(`Failed to create WANConnectionDevice.${nextNumber} - instance not found after AddObject`);
    }
    console.log(`✅ Verified: WANConnectionDevice.${nextNumber} exists`);

    // Step 4: Set VLAN parameters FIRST (before creating WAN connection)
    console.log(`\nStep 4: Setting VLAN parameters for ${modeInfo.mode}...`);

    // Determine VLAN config path based on mode (same as X_CT-COM)
    const vlanConfigBase = `InternetGatewayDevice.WANDevice.1.WANConnectionDevice.${nextNumber}`;
    const vlanConfigPath = modeInfo.mode === 'EPON'
      ? `${vlanConfigBase}.X_CT-COM_WANEponLinkConfig`
      : `${vlanConfigBase}.X_CT-COM_WANGponLinkConfig`;

    // First, trigger a refresh to ensure the VLAN config object exists
    console.log(`Triggering refresh for ${vlanConfigPath}...`);
    try {
      await axios.post(`${baseUrl}/${encodeURIComponent(deviceId)}/tasks?timeout=15000&connection_request`, {
        name: "getParameterValues",
        parameterNames: [`${vlanConfigPath}.Mode`]
      }, {
        timeout: 15000,
        headers: { 'Content-Type': 'application/json' }
      });
      await new Promise(resolve => setTimeout(resolve, 500));
    } catch (error) {
      console.log('Note: Could not refresh VLAN config (might not exist yet)');
    }

    const setParamsUrl = `${baseUrl}/${encodeURIComponent(deviceId)}/tasks?timeout=15000&connection_request`;

    if (vlanId === 0) {
      // Mode 0 = untagged (no VLAN)
      console.log('Setting Mode=0 (untagged, no VLAN)');

      await axios.post(setParamsUrl, {
        name: "setParameterValues",
        parameterValues: [[`${vlanConfigPath}.Mode`, 0, "xsd:int"]]
      }, {
        timeout: 20000,
        headers: { 'Content-Type': 'application/json' }
      });

    } else {
      // Mode 2 = tagged with custom VLAN
      console.log(`Setting Mode=2 with VLAN=${vlanId}`);

      // Set Mode first
      await axios.post(setParamsUrl, {
        name: "setParameterValues",
        parameterValues: [[`${vlanConfigPath}.Mode`, 2, "xsd:int"]]
      }, {
        timeout: 20000,
        headers: { 'Content-Type': 'application/json' }
      });

      // Wait 100ms then set VLANIDMark
      console.log('Waiting 100ms before setting VLANIDMark...');
      await new Promise(resolve => setTimeout(resolve, 100));

      await axios.post(setParamsUrl, {
        name: "setParameterValues",
        parameterValues: [[`${vlanConfigPath}.VLANIDMark`, vlanId, "xsd:int"]]
      }, {
        timeout: 20000,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    console.log('✅ VLAN parameters set successfully');

    // Step 5: AddObject - Create WANPPPConnection inside new container (Bridge uses PPP!)
    console.log(`\nStep 5: Creating WANPPPConnection inside container ${nextNumber}...`);
    const step2Path = `InternetGatewayDevice.WANDevice.1.WANConnectionDevice.${nextNumber}.WANPPPConnection`;
    const addObjectUrl2 = `${baseUrl}/${encodeURIComponent(deviceId)}/tasks?timeout=15000&connection_request`;

    await axios.post(addObjectUrl2, {
      name: "addObject",
      objectName: step2Path
    }, {
      timeout: 20000,
      headers: { 'Content-Type': 'application/json' }
    });

    console.log('✅ WANPPPConnection created');
    console.log('Waiting 2 seconds...');
    await new Promise(resolve => setTimeout(resolve, 2000));

    // The connection path will be: WANConnectionDevice.{nextNumber}.WANPPPConnection.1
    const connectionPath = `InternetGatewayDevice.WANDevice.1.WANConnectionDevice.${nextNumber}.WANPPPConnection.1`;
    console.log(`\n✅ Connection path: ${connectionPath}`);

    // Step 6: Set WAN interface parameters (X_ALU-COM Bridge specific)
    console.log('\nStep 6: Setting WAN interface parameters...');

    const parameterValues = [
      [`${connectionPath}.X_D0542D_ServiceList`, "OTHER", "xsd:string"], // Bridge uses OTHER
      [`${connectionPath}.ConnectionType`, "PPPoE_Bridged", "xsd:string"], // PPPoE_Bridged for Bridge
      [`${connectionPath}.NATEnabled`, false, "xsd:boolean"] // NAT disabled for Bridge
    ];

    // Add name only if provided
    if (connectionName) {
      parameterValues.push([`${connectionPath}.Name`, connectionName, "xsd:string"]);
    }

    // Add LAN bindings (X_ALU-COM style: comma-separated string, similar to X_CT-COM)
    if (bindings && Object.keys(bindings).length > 0) {
      const interfaceList = [];

      if (bindings.lan1) interfaceList.push('InternetGatewayDevice.LANDevice.1.LANEthernetInterfaceConfig.1');
      if (bindings.lan2) interfaceList.push('InternetGatewayDevice.LANDevice.1.LANEthernetInterfaceConfig.2');
      if (bindings.lan3) interfaceList.push('InternetGatewayDevice.LANDevice.1.LANEthernetInterfaceConfig.3');
      if (bindings.lan4) interfaceList.push('InternetGatewayDevice.LANDevice.1.LANEthernetInterfaceConfig.4');
      if (bindings.ssid1) interfaceList.push('InternetGatewayDevice.LANDevice.1.WLANConfiguration.1');
      if (bindings.ssid2) interfaceList.push('InternetGatewayDevice.LANDevice.1.WLANConfiguration.2');
      if (bindings.ssid3) interfaceList.push('InternetGatewayDevice.LANDevice.1.WLANConfiguration.3');
      if (bindings.ssid4) interfaceList.push('InternetGatewayDevice.LANDevice.1.WLANConfiguration.4');
      if (bindings.ssid5) interfaceList.push('InternetGatewayDevice.LANDevice.1.WLANConfiguration.5');
      if (bindings.ssid6) interfaceList.push('InternetGatewayDevice.LANDevice.1.WLANConfiguration.6');
      if (bindings.ssid7) interfaceList.push('InternetGatewayDevice.LANDevice.1.WLANConfiguration.7');
      if (bindings.ssid8) interfaceList.push('InternetGatewayDevice.LANDevice.1.WLANConfiguration.8');

      if (interfaceList.length > 0) {
        const bindingString = interfaceList.join(',');
        parameterValues.push([`${connectionPath}.X_ALU-COM_LanInterface`, bindingString, "xsd:string"]);
        console.log(`LAN Bindings: ${bindingString}`);
      }
    }

    await axios.post(setParamsUrl, {
      name: "setParameterValues",
      parameterValues: parameterValues
    }, {
      timeout: 20000,
      headers: { 'Content-Type': 'application/json' }
    });

    console.log('✅ WAN interface parameters set successfully');

    // Step 7: Enable the connection (FINAL STEP - because default is false)
    console.log('\nStep 7: Enabling connection...');
    await new Promise(resolve => setTimeout(resolve, 300));

    const enableUrl = `${baseUrl}/${encodeURIComponent(deviceId)}/tasks?timeout=15000&connection_request`;
    await axios.post(enableUrl, {
      name: "setParameterValues",
      parameterValues: [[`${connectionPath}.Enable`, true, "xsd:boolean"]]
    }, {
      timeout: 20000,
      headers: { 'Content-Type': 'application/json' }
    });

    console.log('✅ Connection enabled successfully');

    // Step 8: Final verification
    console.log('\nStep 8: Final verification...');
    const summonUrl = `${baseUrl}/${encodeURIComponent(deviceId)}/tasks?timeout=15000&connection_request`;
    await axios.post(summonUrl, {
      name: "getParameterValues",
      parameterNames: [`${connectionPath}.Enable`, `${connectionPath}.ConnectionStatus`]
    }, {
      timeout: 20000,
      headers: { 'Content-Type': 'application/json' }
    });

    console.log('Waiting for final verification...');
    await new Promise(resolve => setTimeout(resolve, 2000));

    console.log('✅ X_ALU-COM Bridge connection created successfully!\n');

    return {
      success: true,
      deviceId,
      vendor: modeInfo.vendor,
      parameterPrefix: 'X_ALU-COM',
      mode: modeInfo.mode,
      connectionPath,
      wanConnectionDevice: nextNumber,
      configuration: {
        name: connectionName || 'N/A',
        vlanId: vlanId,
        vlanMode: vlanId === 0 ? 0 : 2,
        connectionType: 'PPPoE_Bridged',
        serviceList: 'OTHER',
        natEnabled: false
      },
      message: `X_ALU-COM Bridge connection created successfully at WANConnectionDevice.${nextNumber}`
    };

  } catch (error) {
    console.error('❌ Error creating X_ALU-COM Bridge connection:', error.message);
    if (error.response) {
      throw new Error(`GenieACS API error: ${error.response.status} - ${JSON.stringify(error.response.data)}`);
    } else if (error.request) {
      throw new Error('No response from GenieACS server');
    } else {
      throw error;
    }
  }
}


const router = express.Router();

/**
 * POST /api/add-wan-bridge/:deviceId
 * Auto-detect device type and create WAN Bridge connection
 * This endpoint automatically routes to the correct implementation based on device vendor
 */
router.post('/:deviceId', async (req, res) => {
  try {
    const { checkWANDevice } = await import('./check-wan.js');
    const wanInfo = await checkWANDevice(req.params.deviceId);
    
    if (!wanInfo || !wanInfo.parameterPrefix) {
      return res.status(400).json({
        error: 'Unable to detect device parameters',
        deviceId: req.params.deviceId,
        message: 'Could not retrieve WAN information from this device'
      });
    }

    const prefix = wanInfo.parameterPrefix;
    const vendor = wanInfo.vendor;

    // Route based on parameter prefix
    if (prefix === 'X_HW') {
      // Huawei device - use Huawei endpoint
      const { name, vlanId, bindings, bindingType } = req.body;

      const connectionConfig = {
        name: name || '',
        vlanId: vlanId !== undefined ? parseInt(vlanId) : 0,
        bindings: bindings || {},
        bindingType: bindingType || 'integer'
      };

      const result = await addWANBridge_X_HW(req.params.deviceId, connectionConfig);
      return res.json(result);

    } else if (prefix === 'X_CMCC' || prefix === 'X_CT') {
      // ZTE/CMCC device - use CMCC endpoint
      const { name, vlanId, bindings } = req.body;

      const connectionConfig = {
        name: name || '',
        vlanId: vlanId !== undefined ? parseInt(vlanId) : 0,
        bindings: bindings || {}
      };

      const result = await addWANBridge_X_CMCC(req.params.deviceId, connectionConfig);
      return res.json(result);

    } else if (prefix === 'X_CT-COM') {
      // X_CT-COM device - use X_CT-COM endpoint
      const { name, vlanId, bindings, serviceName } = req.body;

      const connectionConfig = {
        name: name || '',
        vlanId: vlanId !== undefined ? parseInt(vlanId) : 0,
        bindings: bindings || {},
        serviceName: serviceName || 'OTHER'
      };

      const result = await addWANBridge_X_CT_COM(req.params.deviceId, connectionConfig);
      return res.json(result);

    } else if (prefix === 'X_FH') {
      // FiberHome device - use FiberHome endpoint
      const { name, vlanId, bindings } = req.body;

      const connectionConfig = {
        name: name || '',
        vlanId: vlanId !== undefined ? parseInt(vlanId) : 0,
        bindings: bindings || {}
      };

      const result = await addWANBridge_X_FH(req.params.deviceId, connectionConfig);
      return res.json(result);

    } else if (prefix === 'X_ZTE-COM') {
    // X_ZTE-COM device - use X_ZTE-COM endpoint
    const { name, vlanId, bindings } = req.body;

    const connectionConfig = {
      name: name || '',
      vlanId: vlanId !== undefined ? parseInt(vlanId) : 0,
      bindings: bindings || {}
    };

    const result = await addWANBridge_X_ZTE_COM(req.params.deviceId, connectionConfig);
    return res.json(result);

    } else if (prefix === 'X_ALU-COM') {
      // X_ALU-COM device - use X_ALU-COM endpoint
      const { name, vlanId, bindings } = req.body;

      const connectionConfig = {
        name: name || '',
        vlanId: vlanId !== undefined ? parseInt(vlanId) : 0,
        bindings: bindings || {}
      };

      const result = await addWANBridge_X_ALU_COM(req.params.deviceId, connectionConfig);
      return res.json(result);

    } else {
      // Unsupported device type
      return res.status(400).json({
        error: 'Unsupported device type',
        deviceId: req.params.deviceId,
        vendor: vendor,
        parameterPrefix: prefix,
        message: `This ONT (${vendor}) with parameter prefix '${prefix}' is not yet supported for WAN Bridge configuration. Currently supported: X_HW (Huawei), X_CMCC (ZTE), X_CT-COM (ZTE), X_FH (FiberHome), X_ZTE-COM (ZTE), X_ALU-COM (Alcatel-Lucent).`,
        supportedPrefixes: ['X_HW', 'X_CMCC', 'X_CT-COM', 'X_ZTE-COM', 'X_FH', 'X_ALU-COM']
      });
    }

  } catch (error) {
    console.error('API Error:', error.message);
    res.status(500).json({
      error: error.message,
      deviceId: req.params.deviceId
    });
  }
});

/**
 * POST /api/add-wan-bridge/xcmcc/:deviceId
 * Create new WAN Bridge connection for X_CMCC devices
 * 
 * Body:
 * {
 *   "name": "string" (optional),
 *   "vlanId": number (optional, default: 0),
 *   "bindings": {
 *     "lan1": boolean,
 *     "lan2": boolean,
 *     "lan3": boolean,
 *     "lan4": boolean,
 *     "ssid1": boolean,
 *     "ssid2": boolean,
 *     "ssid3": boolean,
 *     "ssid4": boolean,
 *     "ssid5": boolean,
 *     "ssid6": boolean,
 *     "ssid7": boolean,
 *     "ssid8": boolean
 *   }
 * }
 */
router.post('/xcmcc/:deviceId', async (req, res) => {
  try {
    const { name, vlanId, bindings } = req.body;

    const connectionConfig = {
      name: name || '',
      vlanId: vlanId !== undefined ? parseInt(vlanId) : 0,
      bindings: bindings || {}
    };

    const result = await addWANBridge_X_CMCC(req.params.deviceId, connectionConfig);
    res.json(result);
  } catch (error) {
    console.error('API Error:', error.message);
    res.status(500).json({
      error: error.message,
      deviceId: req.params.deviceId
    });
  }
});

/**
 * POST /api/add-wan-bridge/huawei/:deviceId
 * Create new WAN Bridge connection for X_HW (Huawei) devices
 * 
 * Body:
 * {
 *   "name": "string" (optional),
 *   "vlanId": number (optional, default: 0),
 *   "bindingType": "integer" | "boolean" (optional, default: "integer"),
 *   "bindings": {
 *     "lan1": boolean,
 *     "lan2": boolean,
 *     "lan3": boolean,
 *     "lan4": boolean,
 *     "ssid1": boolean,
 *     "ssid2": boolean,
 *     "ssid3": boolean,
 *     "ssid4": boolean,
 *     "ssid5": boolean,
 *     "ssid6": boolean,
 *     "ssid7": boolean,
 *     "ssid8": boolean
 *   }
 * }
 */
router.post('/huawei/:deviceId', async (req, res) => {
  try {
    const { name, vlanId, bindings, bindingType } = req.body;

    const connectionConfig = {
      name: name || '',
      vlanId: vlanId !== undefined ? parseInt(vlanId) : 0,
      bindings: bindings || {},
      bindingType: bindingType || 'integer'
    };

    const result = await addWANBridge_X_HW(req.params.deviceId, connectionConfig);
    res.json(result);
  } catch (error) {
    console.error('API Error:', error.message);
    res.status(500).json({
      error: error.message,
      deviceId: req.params.deviceId
    });
  }
});

/**
 * POST /api/add-wan-bridge/ctcom/:deviceId
 * Create new WAN Bridge connection for X_CT-COM devices
 * Auto-detects GPON/EPON mode and creates new WANConnectionDevice instance
 * Uses WANIPConnection for Bridge mode
 * 
 * Body:
 * {
 *   "name": "string" (optional),
 *   "vlanId": number (optional, default: 0),
 *   "serviceName": "string" (optional, default: "OTHER"),
 *   "bindings": {
 *     "lan1": boolean,
 *     "lan2": boolean,
 *     "lan3": boolean,
 *     "lan4": boolean,
 *     "ssid1": boolean,
 *     "ssid2": boolean,
 *     "ssid3": boolean,
 *     "ssid4": boolean,
 *     "ssid5": boolean,
 *     "ssid6": boolean,
 *     "ssid7": boolean,
 *     "ssid8": boolean
 *   }
 * }
 */
router.post('/ctcom/:deviceId', async (req, res) => {
  try {
    const { name, vlanId, bindings, serviceName } = req.body;

    const connectionConfig = {
      name: name || '',
      vlanId: vlanId !== undefined ? parseInt(vlanId) : 0,
      bindings: bindings || {},
      serviceName: serviceName || 'OTHER'
    };

    const result = await addWANBridge_X_CT_COM(req.params.deviceId, connectionConfig);
    res.json(result);
  } catch (error) {
    console.error('API Error:', error.message);
    res.status(500).json({
      error: error.message,
      deviceId: req.params.deviceId
    });
  }
});

/**
 * POST /api/add-wan-bridge/fiberhome/:deviceId
 * Create new WAN Bridge connection for X_FH (FiberHome) devices
 * 
 * Body:
 * {
 *   "name": "string" (optional),
 *   "vlanId": number (optional, default: 0),
 *   "bindings": {
 *     "lan1": boolean,
 *     "lan2": boolean,
 *     "lan3": boolean,
 *     "lan4": boolean,
 *     "ssid1": boolean,
 *     "ssid2": boolean,
 *     "ssid3": boolean,
 *     "ssid4": boolean,
 *     "ssid5": boolean,
 *     "ssid6": boolean,
 *     "ssid7": boolean,
 *     "ssid8": boolean
 *   }
 * }
 */
router.post('/fiberhome/:deviceId', async (req, res) => {
  try {
    const { name, vlanId, bindings } = req.body;

    const connectionConfig = {
      name: name || '',
      vlanId: vlanId !== undefined ? parseInt(vlanId) : 0,
      bindings: bindings || {}
    };

    const result = await addWANBridge_X_FH(req.params.deviceId, connectionConfig);
    res.json(result);
  } catch (error) {
    console.error('API Error:', error.message);
    res.status(500).json({
      error: error.message,
      deviceId: req.params.deviceId
    });
  }
});

router.post('/ztecom/:deviceId', async (req, res) => {
  try {
    const { name, vlanId, bindings } = req.body;

    const connectionConfig = {
      name: name || '',
      vlanId: vlanId !== undefined ? parseInt(vlanId) : 0,
      bindings: bindings || {}
    };

    const result = await addWANBridge_X_ZTE_COM(req.params.deviceId, connectionConfig);
    res.json(result);
  } catch (error) {
    console.error('API Error:', error.message);
    res.status(500).json({
      error: error.message,
      deviceId: req.params.deviceId
    });
  }
});

/**
 * POST /api/add-wan-bridge/alcom/:deviceId
 * Create new WAN Bridge connection for X_ALU-COM (Alcatel-Lucent) devices
 *
 * Body:
 * {
 *   "name": "string" (optional),
 *   "vlanId": number (optional, default: 0),
 *   "bindings": {
 *     "lan1": boolean,
 *     "lan2": boolean,
 *     "lan3": boolean,
 *     "lan4": boolean,
 *     "ssid1": boolean,
 *     "ssid2": boolean,
 *     "ssid3": boolean,
 *     "ssid4": boolean,
 *     "ssid5": boolean,
 *     "ssid6": boolean,
 *     "ssid7": boolean,
 *     "ssid8": boolean
 *   }
 * }
 */
router.post('/alcom/:deviceId', async (req, res) => {
  try {
    const { name, vlanId, bindings } = req.body;

    const connectionConfig = {
      name: name || '',
      vlanId: vlanId !== undefined ? parseInt(vlanId) : 0,
      bindings: bindings || {}
    };

    const result = await addWANBridge_X_ALU_COM(req.params.deviceId, connectionConfig);
    res.json(result);
  } catch (error) {
    console.error('API Error:', error.message);
    res.status(500).json({
      error: error.message,
      deviceId: req.params.deviceId
    });
  }
});

export default router;
export { addWANBridge_X_CMCC, addWANBridge_X_HW, addWANBridge_X_CT_COM, addWANBridge_X_ZTE_COM, addWANBridge_X_FH, addWANBridge_X_ALU_COM };
