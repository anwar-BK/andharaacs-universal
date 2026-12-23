import sqlite3 from 'sqlite3';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const dbPath = path.join(__dirname, '..', 'database.sqlite');

/**
 * Migration Script: Add Serial Number to Mapping Nodes
 * Adds serialnumber column to mapping_nodes table to support dual identifier (PPPoE/Serial Number)
 */

async function runMigration() {
  const db = new sqlite3.Database(dbPath);

  return new Promise((resolve, reject) => {
    db.serialize(() => {
      // Check if serialnumber column already exists
      db.all("PRAGMA table_info(mapping_nodes)", [], (err, columns) => {
        if (err) {
          console.error('Error checking table info:', err);
          reject(err);
          return;
        }

        const hasSerialNumber = columns.some(col => col.name === 'serialnumber');

        if (hasSerialNumber) {
          console.log('✓ serialnumber column already exists in mapping_nodes table');
          db.close((err) => {
            if (err) {
              console.error('Error closing database:', err);
              reject(err);
            } else {
              console.log('\n✅ Migration completed successfully (no changes needed)!');
              resolve();
            }
          });
          return;
        }

        // Add serialnumber column to mapping_nodes table
        db.run(`
          ALTER TABLE mapping_nodes ADD COLUMN serialnumber TEXT
        `, (err) => {
          if (err) {
            console.error('Error adding serialnumber column:', err);
            reject(err);
            return;
          }
          console.log('✓ Added serialnumber column to mapping_nodes table');

          // Create index on serialnumber for better performance
          db.run(`
            CREATE INDEX IF NOT EXISTS idx_mapping_nodes_serialnumber ON mapping_nodes(serialnumber)
          `, (err) => {
            if (err) {
              console.error('Error creating serialnumber index:', err);
              reject(err);
              return;
            }
            console.log('✓ Created index on mapping_nodes.serialnumber');

            db.close((err) => {
              if (err) {
                console.error('Error closing database:', err);
                reject(err);
              } else {
                console.log('\n✅ Serial Number Migration Completed Successfully!');
                resolve();
              }
            });
          });
        });
      });
    });
  });
}

// Run migration
runMigration()
  .then(() => {
    console.log('\n🎉 Migration completed successfully!');
    process.exit(0);
  })
  .catch((err) => {
    console.error('\n❌ Migration failed:', err);
    process.exit(1);
  });