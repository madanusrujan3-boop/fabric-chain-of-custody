'use strict';

const { Contract } = require('fabric-contract-api');

// Role-based permissions enforced on-chain. Mirrors backend/src/config/permissions.js
const CHAIN_PERMISSIONS = {
  RegisterEvidence: ['admin', 'investigator'],
  TransferCustody: ['admin', 'investigator', 'analyst', 'custodian'],
  RecordAction: ['admin', 'investigator', 'analyst', 'custodian'],
  UpdateStatus: ['admin', 'investigator', 'custodian'],
  RecordVerification: ['admin', 'investigator', 'analyst', 'custodian', 'auditor'],
};

const VALID_STATUSES = ['collected', 'in_storage', 'under_analysis', 'in_transit', 'presented_in_court', 'archived'];

class CustodyContract extends Contract {
  constructor() {
    super('CustodyContract');
  }

  // Resolve the caller's role. If the Fabric CA identity carries a "role"
  // attribute (attribute-based access control), it wins; otherwise the role
  // passed by the trusted backend gateway is used.
  _resolveRole(ctx, claimedRole) {
    let certRole = null;
    try {
      certRole = ctx.clientIdentity.getAttributeValue('role');
    } catch (e) { /* attribute not present */ }
    if (certRole && claimedRole && certRole !== claimedRole) {
      throw new Error(`Role mismatch: certificate role "${certRole}" does not match "${claimedRole}"`);
    }
    return certRole || claimedRole;
  }

  _authorize(ctx, fn, claimedRole) {
    const role = this._resolveRole(ctx, claimedRole);
    if (!CHAIN_PERMISSIONS[fn].includes(role)) {
      throw new Error(`Access denied: role "${role}" cannot call ${fn}`);
    }
    return role;
  }

  async _get(ctx, evidenceId) {
    const bytes = await ctx.stub.getState(evidenceId);
    if (!bytes || bytes.length === 0) throw new Error(`Evidence ${evidenceId} does not exist`);
    return JSON.parse(bytes.toString());
  }

  async _put(ctx, record, event) {
    record.lastTxId = ctx.stub.getTxID();
    record.lastEvent = event;
    record.eventCount = (record.eventCount || 0) + 1;
    await ctx.stub.putState(record.evidenceId, Buffer.from(JSON.stringify(record)));
    ctx.stub.setEvent(event.type, Buffer.from(JSON.stringify({ evidenceId: record.evidenceId, ...event })));
    return record;
  }

  _timestamp(ctx) {
    const ts = ctx.stub.getTxTimestamp();
    const seconds = typeof ts.seconds === 'object' ? ts.seconds.low : Number(ts.seconds);
    return new Date(seconds * 1000 + Math.floor(ts.nanos / 1e6)).toISOString();
  }

  async EvidenceExists(ctx, evidenceId) {
    const bytes = await ctx.stub.getState(evidenceId);
    return !!bytes && bytes.length > 0;
  }

  async RegisterEvidence(ctx, evidenceId, caseNumber, sha256Hash, evidenceType, title, actorId, actorRole, custodianId) {
    const role = this._authorize(ctx, 'RegisterEvidence', actorRole);
    if (await this.EvidenceExists(ctx, evidenceId)) throw new Error(`Evidence ${evidenceId} already exists`);
    if (!/^[a-f0-9]{64}$/.test(sha256Hash)) throw new Error('sha256Hash must be a 64-char lowercase hex string');

    const record = {
      docType: 'evidence',
      evidenceId, caseNumber, sha256Hash, evidenceType, title,
      collectedBy: actorId,
      currentCustodian: custodianId,
      status: 'collected',
      registeredAt: this._timestamp(ctx),
      registeredByMsp: ctx.clientIdentity.getMSPID(),
    };
    return JSON.stringify(await this._put(ctx, record, {
      type: 'REGISTERED', actorId, actorRole: role, timestamp: record.registeredAt,
    }));
  }

  async TransferCustody(ctx, evidenceId, actorId, actorRole, toUserId, toRole, reason) {
    const role = this._authorize(ctx, 'TransferCustody', actorRole);
    const record = await this._get(ctx, evidenceId);
    if (role !== 'admin' && String(record.currentCustodian) !== String(actorId)) {
      throw new Error('Only the current custodian (or an admin) can transfer custody');
    }
    if (String(record.currentCustodian) === String(toUserId)) throw new Error('Recipient is already the custodian');
    if (!reason) throw new Error('A reason for transfer is required');

    const from = record.currentCustodian;
    record.currentCustodian = toUserId;
    return JSON.stringify(await this._put(ctx, record, {
      type: 'TRANSFERRED', actorId, actorRole: role, from, to: toUserId, toRole, reason,
      timestamp: this._timestamp(ctx),
    }));
  }

  async RecordAction(ctx, evidenceId, actorId, actorRole, action, notes) {
    const role = this._authorize(ctx, 'RecordAction', actorRole);
    const record = await this._get(ctx, evidenceId);
    if (role !== 'admin' && String(record.currentCustodian) !== String(actorId)) {
      throw new Error('Only the current custodian can record actions on this evidence');
    }
    return JSON.stringify(await this._put(ctx, record, {
      type: 'ACTION', actorId, actorRole: role, action, notes, timestamp: this._timestamp(ctx),
    }));
  }

  async UpdateStatus(ctx, evidenceId, actorId, actorRole, newStatus, notes) {
    const role = this._authorize(ctx, 'UpdateStatus', actorRole);
    if (!VALID_STATUSES.includes(newStatus)) throw new Error(`Invalid status ${newStatus}`);
    const record = await this._get(ctx, evidenceId);
    if (role !== 'admin' && String(record.currentCustodian) !== String(actorId)) {
      throw new Error('Only the current custodian can change status');
    }
    const previous = record.status;
    record.status = newStatus;
    return JSON.stringify(await this._put(ctx, record, {
      type: 'STATUS_CHANGED', actorId, actorRole: role, from: previous, to: newStatus, notes,
      timestamp: this._timestamp(ctx),
    }));
  }

  // The hash comparison happens on-chain, so the result can't be faked by the backend.
  async RecordVerification(ctx, evidenceId, actorId, actorRole, computedHash) {
    const role = this._authorize(ctx, 'RecordVerification', actorRole);
    const record = await this._get(ctx, evidenceId);
    const match = record.sha256Hash === computedHash;
    await this._put(ctx, record, {
      type: 'VERIFIED', actorId, actorRole: role, computedHash, match, timestamp: this._timestamp(ctx),
    });
    return JSON.stringify({ evidenceId, match, registeredHash: record.sha256Hash, computedHash });
  }

  async ReadEvidence(ctx, evidenceId) {
    return JSON.stringify(await this._get(ctx, evidenceId));
  }

  async GetEvidenceHistory(ctx, evidenceId) {
    const iterator = await ctx.stub.getHistoryForKey(evidenceId);
    const history = [];
    let res = await iterator.next();
    while (!res.done) {
      if (res.value) {
        const raw = res.value.value;
        const value = raw && raw.length ? JSON.parse(Buffer.from(raw).toString('utf8')) : null;
        history.push({
          txId: res.value.txId,
          isDelete: res.value.isDelete,
          event: value ? value.lastEvent : null,
          state: value,
        });
      }
      res = await iterator.next();
    }
    await iterator.close();
    return JSON.stringify(history.reverse()); // oldest first
  }

  async GetEvidenceByCase(ctx, caseNumber) {
    const query = { selector: { docType: 'evidence', caseNumber } }; // requires CouchDB state DB
    const iterator = await ctx.stub.getQueryResult(JSON.stringify(query));
    const out = [];
    let res = await iterator.next();
    while (!res.done) {
      out.push(JSON.parse(Buffer.from(res.value.value).toString('utf8')));
      res = await iterator.next();
    }
    await iterator.close();
    return JSON.stringify(out);
  }
}

module.exports = CustodyContract;
