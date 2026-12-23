import express from 'express';
import axios from 'axios';
import sqlite3 from 'sqlite3';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const dbPath = path.join(__dirname, 'database.sqlite');

const router = express.Router();

/**
 * Get settings from database
 * @returns {Promise<Object>} - Settings object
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
 * Delete all faults for a specific device
 * DELETE /api/delete-fault/:deviceId
 */
router.delete('/:deviceId', async (req, res) => {
  try {
    const { deviceId } = req.params;

    if (!deviceId) {
      return res.status(400).json({
        error: 'Device ID is required',
        message: 'Please provide a valid device ID'
      });
    }

    const settings = await getSettings();
    const baseUrl = settings.genieAcsUrl;

    if (!baseUrl) {
      return res.status(500).json({
        error: 'Configuration error',
        message: 'GenieACS URL not configured in settings'
      });
    }

    // Use faults endpoint instead of devices endpoint
    const faultsBaseUrl = baseUrl.replace('/devices', '/faults');

    // First, get all faults for this device
    const faultsQuery = JSON.stringify({ device: deviceId });
    const faultsApiUrl = `${faultsBaseUrl}?query=${encodeURIComponent(faultsQuery)}`;

    console.log('Fetching faults for device:', deviceId);
    console.log('Faults API URL:', faultsApiUrl);

    const faultsResponse = await axios.get(faultsApiUrl, {
      timeout: 10000,
      headers: {
        'Accept-Encoding': 'gzip'
      }
    });

    if (!faultsResponse.data || !Array.isArray(faultsResponse.data)) {
      return res.status(404).json({
        error: 'No faults found',
        message: `No faults found for device ${deviceId}`,
        deviceId: deviceId
      });
    }

    const faults = faultsResponse.data;
    console.log(`Found ${faults.length} faults for device ${deviceId}`);

    if (faults.length === 0) {
      return res.json({
        success: true,
        message: 'No faults to delete',
        deviceId: deviceId,
        deletedCount: 0
      });
    }

    // Delete each fault
    const deleteResults = [];
    let successCount = 0;
    let errorCount = 0;

    for (const fault of faults) {
      try {
        const faultId = fault._id;
        const deleteUrl = `${faultsBaseUrl}/${encodeURIComponent(faultId)}`;

        console.log(`Deleting fault ${faultId}...`);

        await axios.delete(deleteUrl, {
          timeout: 5000,
          headers: {
            'Accept-Encoding': 'gzip'
          }
        });

        deleteResults.push({
          faultId: faultId,
          status: 'success',
          code: fault.code,
          message: fault.message
        });

        successCount++;
        console.log(`Successfully deleted fault ${faultId}`);

      } catch (deleteError) {
        console.error(`Failed to delete fault ${fault._id}:`, deleteError.message);

        deleteResults.push({
          faultId: fault._id,
          status: 'error',
          error: deleteError.message,
          code: fault.code,
          message: fault.message
        });

        errorCount++;
      }
    }

    // Return response based on results
    if (errorCount === 0) {
      // All deletions successful
      res.json({
        success: true,
        message: `Successfully deleted all ${successCount} faults for device ${deviceId}`,
        deviceId: deviceId,
        deletedCount: successCount,
        results: deleteResults
      });
    } else if (successCount > 0) {
      // Partial success
      res.status(207).json({
        success: false,
        message: `Partially successful: ${successCount} faults deleted, ${errorCount} failed`,
        deviceId: deviceId,
        deletedCount: successCount,
        failedCount: errorCount,
        results: deleteResults
      });
    } else {
      // All deletions failed
      res.status(500).json({
        error: 'Delete operation failed',
        message: `Failed to delete any faults for device ${deviceId}`,
        deviceId: deviceId,
        deletedCount: 0,
        failedCount: errorCount,
        results: deleteResults
      });
    }

  } catch (error) {
    console.error('Error in delete-fault operation:', error);

    if (error.response) {
      // GenieACS API error
      return res.status(error.response.status).json({
        error: 'GenieACS API error',
        message: `GenieACS returned ${error.response.status}: ${error.response.statusText}`,
        deviceId: req.params.deviceId,
        details: error.response.data
      });
    } else if (error.request) {
      // Network error
      return res.status(502).json({
        error: 'Network error',
        message: 'Unable to connect to GenieACS server',
        deviceId: req.params.deviceId
      });
    } else {
      // Other error
      return res.status(500).json({
        error: 'Internal server error',
        message: error.message,
        deviceId: req.params.deviceId
      });
    }
  }
});

export default router;