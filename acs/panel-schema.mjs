// RC5: initialize current schema on fresh DB, preserve all existing rows.
// Source: bundled migrations 001-007. No legacy DROP/RENAME migrations run at startup.
const schema=[
  "CREATE TABLE IF NOT EXISTS vendors (\n          id INTEGER PRIMARY KEY AUTOINCREMENT,\n          name TEXT NOT NULL,\n          manufacturer_patterns TEXT,\n          product_patterns TEXT,\n          parameter_prefix TEXT,\n          \n          -- WAN Connection Parameters\n          service_list_path TEXT,\n          lan_binding_path TEXT,\n          vlan_id_path TEXT,\n          \n          -- WiFi Parameters\n          wifi_password_path TEXT,\n          \n          -- Security Parameters\n          http_wan_enable_path TEXT,\n          firewall_level_path TEXT,\n          \n          priority INTEGER DEFAULT 10,\n          enabled INTEGER DEFAULT 1,\n          description TEXT,\n          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,\n          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP\n        )",
  "CREATE TABLE IF NOT EXISTS vendor_sub_types (\n          id INTEGER PRIMARY KEY AUTOINCREMENT,\n          vendor_id INTEGER NOT NULL,\n          sub_type_name TEXT NOT NULL,\n          detection_patterns TEXT,\n          parameter_prefix TEXT,\n          priority INTEGER DEFAULT 10,\n          enabled BOOLEAN DEFAULT 1,\n          description TEXT,\n          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,\n          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,\n          FOREIGN KEY (vendor_id) REFERENCES vendors(id) ON DELETE CASCADE,\n          UNIQUE(vendor_id, sub_type_name)\n        )",
  "CREATE TABLE IF NOT EXISTS vendor_parameters (\n          id INTEGER PRIMARY KEY AUTOINCREMENT,\n          vendor_id INTEGER NOT NULL,\n          sub_type_id INTEGER,\n          category TEXT NOT NULL,\n          param_name TEXT NOT NULL,\n          parameter_path TEXT NOT NULL,\n          priority INTEGER DEFAULT 10,\n          enabled BOOLEAN DEFAULT 1,\n          fallback_to_null BOOLEAN DEFAULT 0,\n          description TEXT,\n          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,\n          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,\n          FOREIGN KEY (vendor_id) REFERENCES vendors(id) ON DELETE CASCADE,\n          FOREIGN KEY (sub_type_id) REFERENCES vendor_sub_types(id) ON DELETE CASCADE\n        )",
  "CREATE TABLE IF NOT EXISTS wifi_security_mappings (\n          id INTEGER PRIMARY KEY AUTOINCREMENT,\n          vendor_id INTEGER NOT NULL,\n          raw_security_value TEXT NOT NULL,\n          normalized_security TEXT NOT NULL,\n          description TEXT,\n          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,\n          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,\n          FOREIGN KEY (vendor_id) REFERENCES vendors(id) ON DELETE CASCADE,\n          UNIQUE(vendor_id, raw_security_value)\n        )",
  "CREATE TABLE IF NOT EXISTS map_settings (\n          id INTEGER PRIMARY KEY CHECK(id = 1),\n          center_lat TEXT DEFAULT '-6.2088',\n          center_lng TEXT DEFAULT '106.8456',\n          max_zoom_in TEXT DEFAULT '18',\n          max_zoom_out TEXT DEFAULT '5',\n          default_zoom TEXT DEFAULT '13',\n          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,\n          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP\n        )",
  "CREATE TABLE IF NOT EXISTS mapping_nodes (\n          id INTEGER PRIMARY KEY AUTOINCREMENT,\n          node_id TEXT UNIQUE NOT NULL,\n          type TEXT NOT NULL CHECK(type IN ('server', 'odc', 'odp', 'ont')),\n          name TEXT NOT NULL,\n          latitude REAL NOT NULL,\n          longitude REAL NOT NULL,\n          capacity INTEGER,\n          splitter TEXT,\n          pppoe TEXT,\n          serialnumber TEXT,\n          notes TEXT,\n          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,\n          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP\n        )",
  "CREATE TABLE IF NOT EXISTS mapping_edges (\n          id INTEGER PRIMARY KEY AUTOINCREMENT,\n          edge_id TEXT UNIQUE NOT NULL,\n          source TEXT NOT NULL,\n          target TEXT NOT NULL,\n          fiber_type TEXT CHECK(fiber_type IN ('feeder', 'distribution', 'drop', 'odp_to_odp', 'odp_to_odp_ratio', 'odc_to_odc', 'odc_to_odc_ratio')),\n          distance REAL,\n          waypoints TEXT,\n          notes TEXT,\n          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,\n          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,\n          FOREIGN KEY (source) REFERENCES mapping_nodes(node_id) ON DELETE CASCADE,\n          FOREIGN KEY (target) REFERENCES mapping_nodes(node_id) ON DELETE CASCADE\n        )"
];
const seeds=[
  "INSERT INTO vendors (\n            name, manufacturer_patterns, product_patterns, parameter_prefix,\n            service_list_path, lan_binding_path, vlan_id_path,\n            wifi_password_path, http_wan_enable_path, firewall_level_path,\n            priority, enabled, description\n          ) VALUES (\n            'Huawei',\n            '[\"huawei\"]',\n            '[\"eg8\",\"hg8\",\"hs8\"]',\n            'X_HW',\n            'X_HW_SERVICELIST',\n            'X_HW_LANBIND',\n            'X_HW_VLAN',\n            'PreSharedKey.1.KeyPassphrase',\n            'InternetGatewayDevice.X_HW_Security.AclServices.HTTPWanEnable',\n            'InternetGatewayDevice.X_HW_Security.X_HW_FirewallLevel',\n            10, 1, 'Huawei Technologies ONT devices'\n          )",
  "INSERT INTO vendors (\n            name, manufacturer_patterns, product_patterns, parameter_prefix,\n            service_list_path, lan_binding_path, vlan_id_path,\n            wifi_password_path, http_wan_enable_path, firewall_level_path,\n            priority, enabled, description\n          ) VALUES (\n            'ZTE CT-COM',\n            '[\"zte\",\"zicg\",\"ciot\",\"ggcl\",\"hwtc\"]',\n            '[\"f663nv3a\",\"f6600\",\"zxhn\"]',\n            'X_CT-COM',\n            'X_CT-COM_ServiceList',\n            'X_CT-COM_LanInterface',\n            'X_CT-COM_WANEponLinkConfig.VLANIDMark',\n            'KeyPassphrase',\n            NULL,\n            NULL,\n            10, 1, 'ZTE China Telecom variant'\n          )",
  "INSERT INTO vendors (\n            name, manufacturer_patterns, product_patterns, parameter_prefix,\n            service_list_path, lan_binding_path, vlan_id_path,\n            wifi_password_path, http_wan_enable_path, firewall_level_path,\n            priority, enabled, description\n          ) VALUES (\n            'ZTE CMCC',\n            '[\"zte\",\"zicg\",\"ciot\"]',\n            '[\"f663nv9\",\"f677\"]',\n            'X_CMCC',\n            'X_CMCC_ServiceList',\n            'X_CMCC_LanInterface',\n            'X_CMCC_VLANID',\n            'KeyPassphrase',\n            NULL,\n            NULL,\n            9, 1, 'ZTE China Mobile variant'\n          )",
  "INSERT INTO vendors (\n            name, manufacturer_patterns, product_patterns, parameter_prefix,\n            service_list_path, lan_binding_path, vlan_id_path,\n            wifi_password_path, http_wan_enable_path, firewall_level_path,\n            priority, enabled, description\n          ) VALUES (\n            'ZTE',\n            '[\"zte\"]',\n            '[]',\n            'X_CMCC',\n            'X_CMCC_ServiceList',\n            'X_CMCC_LanInterface',\n            'X_CMCC_VLANID',\n            'KeyPassphrase',\n            NULL,\n            NULL,\n            5, 1, 'ZTE default fallback'\n          )",
  "INSERT INTO vendors (\n            name, manufacturer_patterns, product_patterns, parameter_prefix,\n            service_list_path, lan_binding_path, vlan_id_path,\n            wifi_password_path, http_wan_enable_path, firewall_level_path,\n            priority, enabled, description\n          ) VALUES (\n            'FiberHome',\n            '[\"fh\"]',\n            '[\"an5506\",\"hg6145\"]',\n            'X_FH',\n            NULL,\n            NULL,\n            'VLANID',\n            'KeyPassphrase',\n            NULL,\n            NULL,\n            10, 1, 'FiberHome Telecommunication Technologies ONT devices'\n          )"
];
const indexes=[
  "CREATE INDEX IF NOT EXISTS idx_mapping_nodes_node_id ON mapping_nodes(node_id)",
  "CREATE INDEX IF NOT EXISTS idx_mapping_nodes_type ON mapping_nodes(type)",
  "CREATE INDEX IF NOT EXISTS idx_mapping_edges_source ON mapping_edges(source)",
  "CREATE INDEX IF NOT EXISTS idx_mapping_edges_target ON mapping_edges(target)"
];
const required={
  "vendors": [
    "id",
    "name",
    "manufacturer_patterns",
    "product_patterns",
    "parameter_prefix",
    "service_list_path",
    "lan_binding_path",
    "vlan_id_path",
    "wifi_password_path",
    "http_wan_enable_path",
    "firewall_level_path",
    "priority",
    "enabled",
    "description",
    "created_at",
    "updated_at"
  ],
  "mapping_nodes": [
    "id",
    "node_id",
    "type",
    "name",
    "latitude",
    "longitude",
    "capacity",
    "splitter",
    "pppoe",
    "notes",
    "created_at",
    "updated_at"
  ],
  "mapping_edges": [
    "id",
    "edge_id",
    "source",
    "target",
    "fiber_type",
    "distance",
    "waypoints",
    "notes",
    "created_at",
    "updated_at"
  ],
  "map_settings": [
    "id",
    "center_lat",
    "center_lng",
    "max_zoom_in",
    "max_zoom_out",
    "default_zoom",
    "created_at",
    "updated_at"
  ]
};
export async function ensurePanelSchema({all,run}) {
 await run('BEGIN IMMEDIATE');
 try {
  const existing=new Set((await all("SELECT name FROM sqlite_master WHERE type='table'")).map(x=>x.name));
  for(const sql of schema)await run(sql);
  await run(`CREATE TABLE IF NOT EXISTS wifi_security_config (id INTEGER PRIMARY KEY AUTOINCREMENT, product_class TEXT NOT NULL UNIQUE, security_types TEXT NOT NULL, password_param_path TEXT NOT NULL, created_at DATETIME DEFAULT CURRENT_TIMESTAMP, updated_at DATETIME DEFAULT CURRENT_TIMESTAMP)`);
  for(const [table,columns] of Object.entries(required)){
   const present=new Set((await all('PRAGMA table_info('+table+')')).map(x=>x.name));
   if(columns.some(c=>!present.has(c)))throw Error('Schema '+table+' lama tidak kompatibel; gunakan DB LAB baru atau migrasi terpisah.');
   if(table==='mapping_nodes'&&!present.has('serialnumber'))await run('ALTER TABLE mapping_nodes ADD COLUMN serialnumber TEXT');
  }
  for(const sql of indexes)await run(sql);
  if(!existing.has('vendors'))for(const sql of seeds)await run(sql);
  await run("INSERT OR IGNORE INTO map_settings (id) VALUES (1)");
  await run('COMMIT');
 }catch(e){await run('ROLLBACK');throw e;}
}
