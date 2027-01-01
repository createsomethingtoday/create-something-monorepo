# Fixed-step kernels. Each direction moves the boat one cell.
def move($key):
  if   $key == "E" then .x += 1
  elif $key == "W" then .x -= 1
  elif $key == "N" then .y += 1
  elif $key == "S" then .y -= 1
  else error("Move E, W, N or S") end;

def lights($build; $beacon):
  (.x - $beacon.x) as $dx | (.y - $beacon.y) as $dy
  | ($dx*$dx + $dy*$dy) as $d2
  | if $build == "1.0" then ($d2 | sqrt) <= 1
    elif $build == "1.1" then $d2 < 1  # regression at the outer edge
    elif $build == "1.2" then $d2 <= 1
    else error("Unrecognized build") end;

def tick($level; $build; $key):
  move($key) | .ticks += 1
  | if .x < 0 or .x > 10 or .y < 0 or .y > 2 then error("Left the harbor") else . end
  | reduce $level.beacons[] as $b (.;
      if lights($build; $b) and (.lit | index($b.id) == null)
      then .lit += [$b.id] else . end);
