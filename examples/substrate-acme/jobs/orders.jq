if type != "array" or length == 0 or length > 5000 then error("Expected 1 to 5000 orders")
elif any(.[]; (.id | type != "string" or (test("^[A-Z0-9-]{1,24}\\z") | not))
  or (.cents | type != "number" or . < 0 or . > 9007199254740991 or floor != .))
then error("Check order IDs and amounts in cents")
else map({id,cents}) as $rows
| ($rows | group_by(.id) | map(select(length > 1))) as $groups
| {rows: ($rows|length),
   repeated: ($groups | map(.[0].id)),
   conflicts: ($groups | map(select((map(.cents)|unique|length)>1) | .[0].id)),
   corrected: (reduce $rows[] as $r ({}; .[$r.id] = $r) | [.[]])}
end
