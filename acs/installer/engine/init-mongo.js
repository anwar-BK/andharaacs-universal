// Runs only during initial creation of this isolated database.
// mongosh (modern) and the legacy mongo 4.4 shell have different env APIs.
var password = typeof process !== 'undefined' && process.env && process.env.ACS_MONGO_APP_PASSWORD
  ? process.env.ACS_MONGO_APP_PASSWORD : _getEnv('ACS_MONGO_APP_PASSWORD');
if (typeof password !== 'string' || !/^[a-f0-9]{64}$/.test(password)) throw new Error('Missing generated app password');
var app = db.getSiblingDB('genieacs');
app.createUser({user:'andhara',pwd:password,roles:[{role:'readWrite',db:'genieacs'}]});
