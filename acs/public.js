import express from 'express';
import sqlite3 from 'sqlite3';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const dbPath = path.join(__dirname, 'database.sqlite');

const router = express.Router();

/**
 * Public API Endpoints
 * These endpoints don't require authentication
 */

// GET /api/public/app-name - Get application name
router.get('/app-name', (req, res) => {
  const db = new sqlite3.Database(dbPath);
  
  db.get('SELECT value FROM settings WHERE key = ?', ['appName'], (err, row) => {
    db.close();
    
    if (err) {
      console.error('Error getting app name:', err);
      // Return default name on error
      return res.json({
        appName: 'GenieACS Panel',
        version: '1.7.0'
      });
    }
    
    res.json({
      appName: row ? row.value : 'GenieACS Panel',
      version: '1.7.0'
    });
  });
});

export default router;