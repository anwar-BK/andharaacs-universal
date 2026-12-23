import sqlite3 from 'sqlite3';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const dbPath = path.join(__dirname, '..', 'database.sqlite');

/**
 * Migration Script: Update Mapping Edges Fiber Types for ODC
 * Updates the CHECK constraint on mapping_edges.fiber_type to include new ODC-to-ODC types
 */

async function runMigration() {
  const db = new sqlite3.Database(dbPath);

  return new Promise((resolve, reject) => {
    db.serialize(() => {
      console.log('🔄 Updating mapping_edges fiber_type constraint for ODC types...');

      // SQLite doesn't support ALTER TABLE DROP CONSTRAINT directly
      // We need to recreate the table with the new constraint
      db.run(`
        CREATE TABLE IF NOT EXISTS mapping_edges_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          edge_id TEXT UNIQUE NOT NULL,
          source TEXT NOT NULL,
          target TEXT NOT NULL,
          fiber_type TEXT CHECK(fiber_type IN ('feeder', 'distribution', 'drop', 'odp_to_odp', 'odp_to_odp_ratio', 'odc_to_odc', 'odc_to_odc_ratio')),
          distance REAL,
          waypoints TEXT,
          notes TEXT,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (source) REFERENCES mapping_nodes(node_id) ON DELETE CASCADE,
          FOREIGN KEY (target) REFERENCES mapping_nodes(node_id) ON DELETE CASCADE
        )
      `, (err) => {
        if (err) {
          console.error('Error creating new mapping_edges table:', err);
          reject(err);
          return;
        }
        console.log('✓ Created new mapping_edges table with updated constraint');

        // Copy data from old table to new table
        db.run(`
          INSERT INTO mapping_edges_new (id, edge_id, source, target, fiber_type, distance, waypoints, notes, created_at, updated_at)
          SELECT id, edge_id, source, target, fiber_type, distance, waypoints, notes, created_at, updated_at
          FROM mapping_edges
        `, (err) => {
          if (err) {
            console.error('Error copying data to new table:', err);
            reject(err);
            return;
          }
          console.log('✓ Copied existing data to new table');

          // Drop old table
          db.run('DROP TABLE mapping_edges', (err) => {
            if (err) {
              console.error('Error dropping old table:', err);
              reject(err);
              return;
            }
            console.log('✓ Dropped old mapping_edges table');

            // Rename new table to old name
            db.run('ALTER TABLE mapping_edges_new RENAME TO mapping_edges', (err) => {
              if (err) {
                console.error('Error renaming table:', err);
                reject(err);
                return;
              }
              console.log('✓ Renamed new table to mapping_edges');

              // Recreate indexes
              db.run(`
                CREATE INDEX IF NOT EXISTS idx_mapping_edges_source ON mapping_edges(source)
              `, (err) => {
                if (err) {
                  console.error('Error recreating source index:', err);
                  reject(err);
                  return;
                }

                db.run(`
                  CREATE INDEX IF NOT EXISTS idx_mapping_edges_target ON mapping_edges(target)
                `, (err) => {
                  if (err) {
                    console.error('Error recreating target index:', err);
                    reject(err);
                    return;
                  }

                  db.close((err) => {
                    if (err) {
                      console.error('Error closing database:', err);
                      reject(err);
                    } else {
                      console.log('\n✅ ODC Fiber Types Migration Completed Successfully!');
                      console.log('   - Updated CHECK constraint to include: feeder, distribution, drop, odp_to_odp, odp_to_odp_ratio, odc_to_odc, odc_to_odc_ratio');
                      resolve();
                    }
                  });
                });
              });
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