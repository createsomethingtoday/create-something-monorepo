#!/bin/zsh -f
set -eu
cd -P "${0:A:h}"
./acme open
