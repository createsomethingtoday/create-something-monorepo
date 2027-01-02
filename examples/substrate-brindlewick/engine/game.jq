include "kernels";

def harbor:
  {name:"Harbor Run", moves:"EEEEENEEEEES",
   beacons:[{id:"pier",x:3,y:0},{id:"buoy",x:7,y:1},{id:"tower",x:10,y:2}]};

def play($level; $build):
  reduce ($level.moves | split("")[]) as $key
    ({x:0, y:0, ticks:0, lit:[]}; tick($level; $build; $key))
  | . + {build:$build, replay:$level.name,
         result:(if (.lit | length)==3 and .ticks==12 and .x==10 and .y==0
                 then "pass" else "error" end)};
