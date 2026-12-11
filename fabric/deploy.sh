#!/usr/bin/env bash
# Brings up the Fabric test network and deploys the custody chaincode.
# Usage: FABRIC_SAMPLES=~/fabric-samples ./fabric/deploy.sh
set -euo pipefail

FABRIC_SAMPLES="${FABRIC_SAMPLES:-$HOME/fabric-samples}"
CC_PATH="$(cd "$(dirname "$0")/../chaincode" && pwd)"

if [ ! -d "$FABRIC_SAMPLES/test-network" ]; then
  echo "fabric-samples not found at $FABRIC_SAMPLES"
  echo "Install with: curl -sSLO https://raw.githubusercontent.com/hyperledger/fabric/main/scripts/install-fabric.sh && chmod +x install-fabric.sh && ./install-fabric.sh docker samples binary"
  exit 1
fi

cd "$FABRIC_SAMPLES/test-network"
./network.sh down
# CouchDB is required for GetEvidenceByCase rich queries; -ca starts Fabric CAs for user enrollment
./network.sh up createChannel -c mychannel -ca -s couchdb
./network.sh deployCC -c mychannel -ccn custody -ccp "$CC_PATH" -ccl javascript

echo
echo "Chaincode deployed. Set these in backend/.env:"
echo "  LEDGER_MODE=fabric"
echo "  FABRIC_CRYPTO_PATH=$FABRIC_SAMPLES/test-network/organizations/peerOrganizations/org1.example.com"
