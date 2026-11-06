#!/bin/sh
# usage: cover.sh CIK ACCESSION DOC  -> prints the cover's share counts with their contexts
UA="Meridian (https://meridianstock.app)"
acc=$(echo "$2" | tr -d -)
curl -sS -A "$UA" "https://www.sec.gov/Archives/edgar/data/$1/$acc/$3" | tr '\n' ' ' | grep -o 'name="dei:EntityCommonStockSharesOutstanding"[^>]*>[^<]*' | sed 's/.*contextRef="\([^"]*\)".*>\([^<]*\)/\1 \2/'
