// JSON-file order store. Writes go to a temp file first, then replace the original in one step,
// so a crash mid-write cannot leave a half-written file.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const FILE = path.join(__dirname, '..', 'data', 'orders.json');

function readAll() {
  try {
    return JSON.parse(fs.readFileSync(FILE, 'utf8'));
  } catch {
    return {};
  }
}

function writeAll(orders) {
  const tmp = `${FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(orders, null, 2));
  fs.renameSync(tmp, FILE);
}

function newId() {
  const d = new Date();
  const ymd = `${String(d.getFullYear()).slice(2)}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  return `SD${ymd}${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

function create(order) {
  const orders = readAll();
  const record = { id: newId(), createdAt: new Date().toISOString(), history: [], ...order };
  orders[record.id] = record;
  writeAll(orders);
  return record;
}

function get(id) {
  return readAll()[id] || null;
}

function list() {
  return Object.values(readAll()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

function update(id, changes) {
  const orders = readAll();
  if (!orders[id]) return null;
  orders[id] = { ...orders[id], ...changes, updatedAt: new Date().toISOString() };
  writeAll(orders);
  return orders[id];
}

module.exports = { create, get, list, update };
