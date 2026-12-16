#!/bin/bash
# QA only (server must run with PIONEERS_DEBUG=1): scripts/qapatch.sh CODE '<json patch>'
# patch keys: phase current dice robber bank hand dev newDev sf{pirate,gold,afterGold,shipMoved,shipsNew,bonus} hexes set:[[path,value],...]
curl -s -X POST "${API:-localhost:4000}/api/debug/patch" -H 'content-type: application/json' -d "{\"code\":\"$1\",\"patch\":$2}"
