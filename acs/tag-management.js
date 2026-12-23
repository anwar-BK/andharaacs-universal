import express from 'express';
import sqlite3 from 'sqlite3';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const router = express.Router();

// Database setup
const dbPath = path.join(__dirname, 'database.sqlite');
const db = new sqlite3.Database(dbPath);

// POST /api/devices/:deviceId/tags/:tag - Add a tag to a device
router.post('/:deviceId/tags/:tag', async (req, res) => {
  try {
    const { deviceId, tag } = req.params;
    
    // Get GenieACS URL from database
    db.get('SELECT value FROM settings WHERE key = ?', ['genieAcsUrl'], async (err, row) => {
      if (err) {
        console.error('Database error:', err);
        return res.status(500).json({ 
          error: 'Database error',
          detail: err.message
        });
      }

      if (!row) {
        return res.status(500).json({ 
          error: 'GenieACS URL not configured',
          detail: 'Please configure GenieACS URL in settings first'
        });
      }

      const baseUrl = row.value;
      const apiUrl = `${baseUrl.replace('/devices', '')}/devices/${encodeURIComponent(deviceId)}/tags/${encodeURIComponent(tag)}`;
      
      try {
        const response = await fetch(apiUrl, {
          method: 'POST',
          headers: {
            'Accept': 'application/json',
            'Content-Type': 'application/json'
          }
        });

        if (!response.ok) {
          return res.status(response.status).json({
            error: 'Failed to add tag in GenieACS',
            detail: `Status: ${response.status} ${response.statusText}`
          });
        }

        res.json({
          success: true,
          message: `Tag "${tag}" added to device ${deviceId}`
        });

      } catch (fetchError) {
        console.error('Error adding tag:', fetchError);
        res.status(500).json({
          error: 'Failed to add tag in GenieACS',
          detail: fetchError.message
        });
      }
    });

  } catch (error) {
    console.error('Error in add tag endpoint:', error);
    res.status(500).json({
      error: 'Internal server error',
      detail: error.message
    });
  }
});

// DELETE /api/devices/:deviceId/tags/:tag - Remove a tag from a device
router.delete('/:deviceId/tags/:tag', async (req, res) => {
  try {
    const { deviceId, tag } = req.params;
    
    // Get GenieACS URL from database
    db.get('SELECT value FROM settings WHERE key = ?', ['genieAcsUrl'], async (err, row) => {
      if (err) {
        console.error('Database error:', err);
        return res.status(500).json({ 
          error: 'Database error',
          detail: err.message
        });
      }

      if (!row) {
        return res.status(500).json({ 
          error: 'GenieACS URL not configured',
          detail: 'Please configure GenieACS URL in settings first'
        });
      }

      const baseUrl = row.value;
      const apiUrl = `${baseUrl.replace('/devices', '')}/devices/${encodeURIComponent(deviceId)}/tags/${encodeURIComponent(tag)}`;
      
      try {
        const response = await fetch(apiUrl, {
          method: 'DELETE',
          headers: {
            'Accept': 'application/json',
            'Content-Type': 'application/json'
          }
        });

        if (!response.ok) {
          return res.status(response.status).json({
            error: 'Failed to remove tag in GenieACS',
            detail: `Status: ${response.status} ${response.statusText}`
          });
        }

        res.json({
          success: true,
          message: `Tag "${tag}" removed from device ${deviceId}`
        });

      } catch (fetchError) {
        console.error('Error removing tag:', fetchError);
        res.status(500).json({
          error: 'Failed to remove tag in GenieACS',
          detail: fetchError.message
        });
      }
    });

  } catch (error) {
    console.error('Error in remove tag endpoint:', error);
    res.status(500).json({
      error: 'Internal server error',
      detail: error.message
    });
  }
});

export default router;