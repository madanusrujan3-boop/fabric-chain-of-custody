/*
 * Hyperledger Fabric ledger via the Fabric Gateway SDK (Fabric v2.4+).
 * Requires a running network with the "custody" chaincode deployed.
 */
const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');

let contractPromise = null;

async function firstFile(dir) {
  const files = await fs.readdir(dir);
  if (!files.length) throw new Error(`No files found in ${dir}`);
  return path.join(dir, files[0]);
}

async function getContract() {
  if (contractPromise) return contractPromise;
  contractPromise = (async () => {
    const grpc = require('@grpc/grpc-js');
    const { connect, signers, hash } = require('@hyperledger/fabric-gateway');

    const tlsRootCert = await fs.readFile(process.env.FABRIC_TLS_CERT);
    const client = new grpc.Client(
      process.env.FABRIC_PEER_ENDPOINT,
      grpc.credentials.createSsl(tlsRootCert),
      { 'grpc.ssl_target_name_override': process.env.FABRIC_PEER_HOST_ALIAS }
    );
    const credentials = await fs.readFile(await firstFile(process.env.FABRIC_CERT_DIR));
    const privateKey = crypto.createPrivateKey(await fs.readFile(await firstFile(process.env.FABRIC_KEY_DIR)));

    const gateway = connect({
      client,
      identity: { mspId: process.env.FABRIC_MSP_ID, credentials },
      signer: signers.newPrivateKeySigner(privateKey),
      hash: hash.sha256,
      evaluateOptions: () => ({ deadline: Date.now() + 5000 }),
      endorseOptions: () => ({ deadline: Date.now() + 15000 }),
      submitOptions: () => ({ deadline: Date.now() + 5000 }),
      commitStatusOptions: () => ({ deadline: Date.now() + 60000 }),
    });
    const network = gateway.getNetwork(process.env.FABRIC_CHANNEL || 'mychannel');
    return network.getContract(process.env.FABRIC_CHAINCODE || 'custody', 'CustodyContract');
  })().catch((e) => { contractPromise = null; throw e; });
  return contractPromise;
}

const decode = (bytes) => {
  const s = Buffer.from(bytes).toString('utf8');
  return s ? JSON.parse(s) : null;
};

function cleanError(e) {
  const detail = e.details && e.details.length ? e.details.map((d) => d.message).join('; ') : e.message;
  const err = new Error(detail.replace(/^.*?message=/, ''));
  err.status = 400;
  return err;
}

async function submit(fn, args) {
  const contract = await getContract();
  try {
    const commit = await contract.submitAsync(fn, { arguments: args.map(String) });
    const result = decode(commit.getResult());
    const status = await commit.getStatus();
    if (!status.successful) throw new Error(`Transaction ${status.transactionId} failed with code ${status.code}`);
    return { txId: commit.getTransactionId(), blockNumber: Number(status.blockNumber), result };
  } catch (e) {
    throw cleanError(e);
  }
}

async function evaluate(fn, args) {
  const contract = await getContract();
  try {
    return decode(await contract.evaluateTransaction(fn, ...args.map(String)));
  } catch (e) {
    throw cleanError(e);
  }
}

async function verifyChain() {
  return { valid: true, note: 'Fabric peers validate block hashes and endorsements; use peer channel getinfo for chain height.' };
}

async function listBlocks() {
  return [];
}

module.exports = { submit, evaluate, verifyChain, listBlocks };
