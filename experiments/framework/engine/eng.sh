set -eu
: "${ENG:?Set ENG to the Creator development tree resources/3d/engine directory}"
"$ENG/node_modules/.bin/jest" --config ./jest.config.cjs --runInBand
