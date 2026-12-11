/*
 * Local ledger: runs the real chaincode (chaincode/lib/custodyContract.js) against a
 * mock Fabric stub whose world state and history live in an append-only, hash-chained
 * MySQL table. Each block's hash covers the previous block's hash, so editing any
 * past block breaks every hash after it and is detected by verifyChain().
 */
const crypto = require('crypto');
const path = require('path');
const Module = require('module');
const pool = require('../config/db');

// Let the shared chaincode file resolve fabric-contract-api from the backend's node_modules
const backendModules = path.resolve(__dirname, '../../node_modules');
process.env.NODE_PATH = [backendModules, process.env.NODE_PATH].filter(Boolean).join(path.delimiter);
Module._initPaths();
const CustodyContract = require('../../../chaincode/lib/custodyContract');

const contract = new CustodyContract();
const GENESIS_HASH = '0'.repeat(64);
let queue = Promise.resolve(); // serialize writes so block numbers stay contiguous

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

function blockHash(b) {
  return sha256([b.block_number, b.tx_id, b.evidence_id, b.function_name,
    JSON.stringify(b.payload), b.previous_hash].join('|'));
}

async function latestState(evidenceId) {
  const [rows] = await pool.query(
    'SELECT payload FROM ledger_blocks WHERE evidence_id = ? ORDER BY block_number DESC LIMIT 1',
    [evidenceId]
  );
  if (!rows.length) return null;
  const p = typeof rows[0].payload === 'string' ? JSON.parse(rows[0].payload) : rows[0].payload;
  return p.state;
}

function makeCtx(txId, writes) {
  const now = Date.now();
  return {
    stub: {
      getTxID: () => txId,
      getTxTimestamp: () => ({ seconds: Math.floor(now / 1000), nanos: (now % 1000) * 1e6 }),
      getState: async (key) => {
        if (writes.has(key)) return Buffer.from(writes.get(key));
        const state = await latestState(key);
        return state ? Buffer.from(JSON.stringify(state)) : Buffer.alloc(0);
      },
      putState: async (key, value) => { writes.set(key, value.toString()); },
      setEvent: () => {},
    },
    clientIdentity: {
      getAttributeValue: () => null,
      getMSPID: () => 'LocalLedgerMSP',
    },
  };
}

async function submit(fn, args) {
  const run = async () => {
    const txId = sha256(crypto.randomBytes(32).toString('hex') + Date.now());
    const writes = new Map();
    const resultStr = await contract[fn](makeCtx(txId, writes), ...args.map(String));

    for (const [key, value] of writes) {
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const [last] = await conn.query(
          'SELECT block_number, block_hash FROM ledger_blocks ORDER BY block_number DESC LIMIT 1 FOR UPDATE'
        );
        const block = {
          block_number: last.length ? last[0].block_number + 1 : 0,
          tx_id: txId,
          evidence_id: key,
          function_name: fn,
          payload: { args: args.map(String), state: JSON.parse(value) },
          previous_hash: last.length ? last[0].block_hash : GENESIS_HASH,
        };
        block.block_hash = blockHash(block);
        await conn.query(
          `INSERT INTO ledger_blocks (block_number, tx_id, evidence_id, function_name, payload, previous_hash, block_hash)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [block.block_number, block.tx_id, block.evidence_id, block.function_name,
           JSON.stringify(block.payload), block.previous_hash, block.block_hash]
        );
        await conn.commit();
      } catch (e) {
        await conn.rollback();
        throw e;
      } finally {
        conn.release();
      }
    }
    return { txId, result: resultStr ? JSON.parse(resultStr) : null };
  };
  const p = queue.then(run, run);
  queue = p.catch(() => {});
  return p;
}

async function evaluate(fn, args) {
  if (fn === 'ReadEvidence') {
    const state = await latestState(args[0]);
    if (!state) throw new Error(`Evidence ${args[0]} does not exist`);
    return state;
  }
  if (fn === 'GetEvidenceHistory') {
    const [rows] = await pool.query(
      'SELECT block_number, tx_id, payload, block_hash, previous_hash, created_at FROM ledger_blocks WHERE evidence_id = ? ORDER BY block_number',
      [args[0]]
    );
    return rows.map((r) => {
      const p = typeof r.payload === 'string' ? JSON.parse(r.payload) : r.payload;
      return {
        txId: r.tx_id, blockNumber: r.block_number, blockHash: r.block_hash,
        previousHash: r.previous_hash, event: p.state.lastEvent, state: p.state,
      };
    });
  }
  throw new Error(`Unsupported query ${fn}`);
}

async function verifyChain() {
  const [rows] = await pool.query('SELECT * FROM ledger_blocks ORDER BY block_number');
  let prev = GENESIS_HASH;
  for (let i = 0; i < rows.length; i++) {
    const b = { ...rows[i], payload: typeof rows[i].payload === 'string' ? JSON.parse(rows[i].payload) : rows[i].payload };
    if (b.block_number !== i) return { valid: false, blocks: rows.length, brokenAt: i, reason: 'Missing or out-of-order block' };
    if (b.previous_hash !== prev) return { valid: false, blocks: rows.length, brokenAt: i, reason: 'Previous-hash link broken' };
    if (blockHash(b) !== b.block_hash) return { valid: false, blocks: rows.length, brokenAt: i, reason: 'Block contents were altered' };
    prev = b.block_hash;
  }
  return { valid: true, blocks: rows.length, headHash: prev };
}

async function listBlocks(limit = 50, offset = 0) {
  const [rows] = await pool.query(
    `SELECT block_number, tx_id, evidence_id, function_name, previous_hash, block_hash, created_at
     FROM ledger_blocks ORDER BY block_number DESC LIMIT ? OFFSET ?`, [limit, offset]
  );
  return rows;
}

module.exports = { submit, evaluate, verifyChain, listBlocks };
