# Measurement scripts for `design/share-float.md`

Evidence, not product code: nothing in `src/` imports these. They are the
reads and the reduction behind the table in section 4, kept so the numbers can
be reproduced.

```bash
python3 -I float.py RIVN 2025-05-01        # reads EDGAR into ./data, writes out_RIVN.json
sh cover.sh 1874178 0001874178-26-000066 rivn-20260930.htm   # the 10-Q cover's counts
python3 -I reduce.py RIVN 1455696138 'class a|^common'       # the float, holder by holder
```

They send `Meridian (https://meridianstock.app)` as the User-Agent, the same
fallback `sources/sec.ts` uses, and pace at five requests a second.
