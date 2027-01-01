include "game";
# The complete journal must reproduce. Unknown crashes never authorize a write.
def check($version; $result):
  play(harbor; $version)
  | if .result==$result then . else error("Unexpected Harbor Run result. Ask a developer.") end;

def start:
  {active:"1.1", log:[check("1.0";"pass"),check("1.1";"error")]};
def restore:
  .active = "1.0" | .log += [check(.active;"pass")];
def update:
  .active = "1.2" | .log += [check(.active;"pass")];

if $action == "start" then start
else
  if length!=1 then error("Expected one runtime journal") else .[0] end
  | if . != start and . != (start | restore) and . != (start | restore | update)
    then error("Replay evidence changed. Ask a developer.") else . end
  | if $action=="inspect" then .
    elif $action=="recover" and .active=="1.1" then restore
    elif $action=="update" and .active=="1.0" then update
    elif $action=="replay" then play(harbor; .active)
    else error("Unexpected build for this action. Check the journal.") end
end
