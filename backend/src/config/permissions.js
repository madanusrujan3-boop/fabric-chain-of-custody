// Central RBAC policy. The chaincode enforces the same rules on-chain for ledger writes.
const ROLES = ['admin', 'investigator', 'analyst', 'custodian', 'auditor'];

const ROLE_LABELS = {
  admin: 'System administrator',
  investigator: 'Investigator',
  analyst: 'Forensic analyst',
  custodian: 'Evidence custodian',
  auditor: 'Auditor / legal',
};

const PERMISSIONS = {
  admin: [
    'case.view', 'case.create', 'case.update',
    'evidence.view', 'evidence.create', 'evidence.transfer', 'evidence.action',
    'evidence.status', 'evidence.verify', 'evidence.download',
    'users.manage', 'audit.view', 'ledger.view',
  ],
  investigator: [
    'case.view', 'case.create', 'case.update',
    'evidence.view', 'evidence.create', 'evidence.transfer', 'evidence.action',
    'evidence.status', 'evidence.verify', 'evidence.download',
  ],
  analyst: [
    'case.view', 'evidence.view', 'evidence.transfer', 'evidence.action',
    'evidence.verify', 'evidence.download',
  ],
  custodian: [
    'case.view', 'evidence.view', 'evidence.transfer', 'evidence.action',
    'evidence.status', 'evidence.verify',
  ],
  auditor: [
    'case.view', 'evidence.view', 'evidence.verify', 'audit.view', 'ledger.view',
  ],
};

const can = (role, permission) => (PERMISSIONS[role] || []).includes(permission);

module.exports = { ROLES, ROLE_LABELS, PERMISSIONS, can };
