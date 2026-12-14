// Five canvases a team might write, for the tests. Named _test so that it is left out of the package.
// deno-lint-ignore no-explicit-any
export const FIXTURES: Record<string, any> = {
  "front-of-house": {
    "kind": "canvas",
    "name": "Front of house",
    "columns": 8,
    "pages": [
      {
        "name": "1 to 8",
        "pieces": [
          {
            "type": "group",
            "at": [
              1,
              1,
              8,
            ],
            "title": "Into bus 1",
            "repeat": {
              "as": "n",
              "from": 1,
              "to": 8,
            },
            "pieces": [
              {
                "type": "slider",
                "at": [
                  1,
                  1,
                  1,
                  5,
                ],
                "key": "console/input/{n}/bus/1/level",
                "title": {
                  "key": "console/input/{n}/name",
                },
              },
              {
                "type": "slider",
                "at": [
                  1,
                  6,
                ],
                "key": "console/input/{n}/bus/1/pan",
                "title": "Pan",
              },
            ],
          },
        ],
      },
      {
        "name": "9 to 16",
        "pieces": [
          {
            "type": "group",
            "at": [
              1,
              1,
              8,
            ],
            "title": "Into bus 1",
            "repeat": {
              "as": "n",
              "from": 9,
              "to": 16,
            },
            "pieces": [
              {
                "type": "slider",
                "at": [
                  1,
                  1,
                  1,
                  5,
                ],
                "key": "console/input/{n}/bus/1/level",
                "title": {
                  "key": "console/input/{n}/name",
                },
              },
              {
                "type": "slider",
                "at": [
                  1,
                  6,
                ],
                "key": "console/input/{n}/bus/1/pan",
                "title": "Pan",
              },
            ],
          },
        ],
      },
    ],
  },
  "switcher": {
    "kind": "canvas",
    "name": "Switcher",
    "columns": 4,
    "pages": [
      {
        "name": "Program",
        "pieces": [
          {
            "type": "label",
            "at": [
              1,
              1,
              4,
              1,
            ],
            "text": "Program",
          },
          {
            "type": "group",
            "at": [
              1,
              2,
              4,
            ],
            "repeat": {
              "as": "source",
              "from": 1,
              "to": 4,
            },
            "pieces": [
              {
                "type": "button",
                "at": [
                  1,
                  1,
                  1,
                  2,
                ],
                "key": "switch/outlet/{source}/on",
                "value": true,
                "lit": {
                  "key": "switch/outlet/{source}/on",
                  "is": true,
                },
                "color": "red",
                "title": {
                  "key": "switch/outlet/{source}/name",
                },
              },
            ],
          },
          {
            "type": "label",
            "at": [
              1,
              4,
              4,
              1,
            ],
            "text": "Lamp",
          },
          {
            "type": "button",
            "at": [
              1,
              5,
              2,
              2,
            ],
            "key": "generic/ready/lamp_on",
            "lit": {
              "key": "generic/reading/power",
              "is": "on",
            },
            "color": "green",
          },
          {
            "type": "button",
            "at": [
              3,
              5,
              2,
              2,
            ],
            "key": "generic/ready/lamp_off",
            "lit": {
              "key": "generic/reading/power",
              "is": "off",
            },
            "color": "red",
          },
        ],
      },
    ],
  },
  "my-ears": {
    "kind": "canvas",
    "name": "My ears",
    "columns": 4,
    "pages": [
      {
        "name": "Mix",
        "pieces": [
          {
            "type": "label",
            "at": [
              1,
              1,
              4,
              1,
            ],
            "text": "My ears",
            "size": "large",
          },
          {
            "type": "group",
            "at": [
              1,
              2,
              4,
            ],
            "repeat": {
              "as": "n",
              "from": 1,
              "to": 8,
            },
            "pieces": [
              {
                "type": "slider",
                "at": [
                  1,
                  1,
                  1,
                  4,
                ],
                "key": "console/input/{n}/bus/{ears}/level",
                "title": {
                  "key": "console/input/{n}/name",
                },
              },
            ],
          },
        ],
      },
    ],
  },
  "cameras": {
    "kind": "canvas",
    "name": "Cameras",
    "columns": 4,
    "pages": [
      {
        "name": "Presets",
        "pieces": [
          {
            "type": "group",
            "at": [
              1,
              1,
              4,
            ],
            "repeat": {
              "as": "cam",
              "each": [
                "left",
                "center",
                "right",
              ],
            },
            "pieces": [
              {
                "type": "label",
                "at": [
                  1,
                  1,
                  4,
                  1,
                ],
                "text": "Camera {cam}",
              },
              {
                "type": "button",
                "at": [
                  1,
                  2,
                ],
                "device": "camera-{cam}",
                "key": "generic/ready/preset_1",
                "title": "Wide",
              },
              {
                "type": "button",
                "at": [
                  2,
                  2,
                ],
                "device": "camera-{cam}",
                "key": "generic/ready/preset_2",
                "title": "Pulpit",
              },
              {
                "type": "button",
                "at": [
                  3,
                  2,
                ],
                "device": "camera-{cam}",
                "key": "generic/ready/preset_3",
                "title": "Band",
              },
              {
                "type": "button",
                "at": [
                  4,
                  2,
                ],
                "device": "camera-{cam}",
                "key": "generic/ready/preset_4",
                "title": "Keys",
              },
            ],
          },
        ],
      },
      {
        "name": "Move",
        "pieces": [
          {
            "type": "label",
            "at": [
              1,
              1,
              4,
              1,
            ],
            "text": "Camera left",
          },
          {
            "type": "button",
            "at": [
              2,
              2,
            ],
            "device": "camera-left",
            "key": "generic/action/tilt",
            "value": {
              "direction": "up",
            },
            "title": "Up",
          },
          {
            "type": "button",
            "at": [
              1,
              3,
            ],
            "device": "camera-left",
            "key": "generic/action/pan",
            "value": {
              "direction": "left",
            },
            "title": "Left",
          },
          {
            "type": "button",
            "at": [
              3,
              3,
            ],
            "device": "camera-left",
            "key": "generic/action/pan",
            "value": {
              "direction": "right",
            },
            "title": "Right",
          },
          {
            "type": "button",
            "at": [
              2,
              4,
            ],
            "device": "camera-left",
            "key": "generic/action/tilt",
            "value": {
              "direction": "down",
            },
            "title": "Down",
          },
        ],
      },
    ],
  },
  "run-sheet": {
    "kind": "canvas",
    "name": "Run sheet",
    "columns": 4,
    "pages": [
      {
        "name": "Service",
        "pieces": [
          {
            "type": "clock",
            "at": [
              1,
              1,
              4,
              2,
            ],
            "seconds": true,
          },
          {
            "type": "readout",
            "at": [
              1,
              3,
              2,
              1,
            ],
            "key": "generic/reading/power",
            "title": "Lamp",
          },
          {
            "type": "button",
            "at": [
              3,
              3,
              2,
              1,
            ],
            "key": "generic/ready/lamp_on",
            "title": "Lamp on",
            "lit": {
              "key": "generic/reading/power",
              "is": "on",
            },
            "color": "green",
          },
          {
            "type": "toggle",
            "at": [
              1,
              4,
              2,
              1,
            ],
            "key": "switch/outlet/1/on",
            "title": {
              "key": "switch/outlet/1/name",
            },
          },
          {
            "type": "toggle",
            "at": [
              3,
              4,
              2,
              1,
            ],
            "key": "switch/outlet/2/on",
            "title": {
              "key": "switch/outlet/2/name",
            },
          },
          {
            "type": "slider",
            "at": [
              1,
              5,
              4,
              1,
            ],
            "key": "switch/outlet/2/brightness",
            "title": "House lights",
          },
          {
            "type": "button",
            "at": [
              1,
              6,
              2,
              1,
            ],
            "key": "console/input/1/bus/9/level",
            "value": -90,
            "title": "Band out of the stream",
            "color": "red",
          },
          {
            "type": "button",
            "at": [
              3,
              6,
              2,
              1,
            ],
            "key": "console/input/1/bus/9/level",
            "value": 0,
            "title": "Band back",
            "color": "white",
          },
        ],
      },
    ],
  },
};
