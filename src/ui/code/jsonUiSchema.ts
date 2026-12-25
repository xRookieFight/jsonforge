import { ElementRegistry } from "../../core/element/ElementRegistry";
import { ButtonElement } from "../../core/element/impl/ButtonElement";
import { LabelElement } from "../../core/element/impl/LabelElement";
import { PropertyDescriptor } from "../../core/property/base/PropertyType";

const ANCHOR_VALUES = [
  "top_left",
  "top_middle",
  "top_right",
  "left_middle",
  "center",
  "right_middle",
  "bottom_left",
  "bottom_middle",
  "bottom_right"
];

const EDITOR_ONLY_KEYS = new Set<string>([
  ...ButtonElement.FORM_KEYS,
  ...LabelElement.SCOREBOARD_KEYS
]);

const SIZE_AXIS_SCHEMA = {
  oneOf: [
    { type: "number" },
    {
      type: "string",
      examples: ["100%", "100%c", "100% - 4px", "fill", "default"]
    }
  ]
};

function propertyToSchema(desc: PropertyDescriptor): Record<string, unknown> {
  const description = desc.description ?? `${desc.label} (${desc.group})`;

  if (desc.key === "size" || desc.key === "offset") {
    return {
      description,
      oneOf: [
        {
          type: "array",
          minItems: 2,
          maxItems: 2,
          items: SIZE_AXIS_SCHEMA
        },
        {
          type: "string",
          pattern: "^\\$"
        }
      ]
    };
  }

  if (desc.key === "color") {
    return {
      description: "RGB or RGBA tint as 0..1 float array, or a $variable.",
      oneOf: [
        {
          type: "array",
          minItems: 3,
          maxItems: 4,
          items: { type: "number", minimum: 0, maximum: 1 }
        },
        { type: "string", pattern: "^\\$" }
      ]
    };
  }

  if (desc.key === "tiled") {
    return {
      description: "Tile texture horizontally, vertically, or both.",
      oneOf: [
        { type: "boolean" },
        { type: "string", enum: ["x", "y"] }
      ]
    };
  }

  if (desc.key === "nineslice_size") {
    return {
      description: "Nine slice border inset as [left, top, right, bottom] or uniform number.",
      oneOf: [
        { type: "number" },
        { type: "array", minItems: 2, maxItems: 4, items: { type: "number" } }
      ]
    };
  }

  switch (desc.kind) {
    case "anchor":
      return {
        type: "string",
        enum: ANCHOR_VALUES,
        description
      };
    case "enum":
      return {
        type: "string",
        enum: desc.options ?? [],
        description
      };
    case "boolean":
      return { type: "boolean", description };
    case "number":
      return {
        type: "number",
        description,
        ...(desc.min !== undefined ? { minimum: desc.min } : {}),
        ...(desc.max !== undefined ? { maximum: desc.max } : {})
      };
    case "vec2":
      return {
        type: "array",
        minItems: 2,
        maxItems: 2,
        items: { type: "number" },
        description
      };
    case "vec4":
      return {
        type: "array",
        minItems: 4,
        maxItems: 4,
        items: { type: "number" },
        description
      };
    case "stringArray":
      return {
        type: "array",
        items: { oneOf: [{ type: "string" }, { type: "object" }] },
        description
      };
    case "string":
    case "texture":
    default:
      return { type: "string", description };
  }
}

/**
 * Generates a Bedrock JSON UI JSON Schema from the currently registered
 * ElementRegistry types and property schemas.
 */
export function buildJsonUiSchema(): Record<string, unknown> {
  const registeredTypes = ElementRegistry.get().list();
  const typeNames = new Set<string>([
    "panel",
    "stack_panel",
    "collection_panel",
    "scrolling_panel",
    "grid",
    "image",
    "label",
    "button",
    "input_panel",
    "toggle",
    "custom",
    "screen",
    "edit_box"
  ]);

  const controlProps: Record<string, unknown> = {};

  for (const elementType of registeredTypes) {
    typeNames.add(elementType.metadata().jsonUiType);
    for (const desc of elementType.schema().list()) {
      if (EDITOR_ONLY_KEYS.has(desc.key)) continue;
      if (!controlProps[desc.key]) {
        controlProps[desc.key] = propertyToSchema(desc);
      }
    }
  }

  // Ensure common Bedrock properties exist even before registry bootstrap or for new types like grid.
  controlProps["type"] = {
    type: "string",
    enum: [...typeNames].sort(),
    description: "Bedrock JSON UI control type."
  };

  controlProps["controls"] = {
    type: "array",
    description: "Ordered list of child control entries.",
    items: {
      type: "object",
      additionalProperties: { $ref: "#/$defs/control" }
    }
  };

  controlProps["bindings"] = {
    type: "array",
    description: "Data bindings evaluated by the Bedrock UI engine.",
    items: { $ref: "#/$defs/binding" }
  };

  controlProps["grid_dimensions"] = controlProps["grid_dimensions"] ?? {
    type: "array",
    minItems: 2,
    maxItems: 2,
    items: { type: "integer", minimum: 1 },
    description: "Number of [columns, rows] for a grid control."
  };

  controlProps["grid_position"] = controlProps["grid_position"] ?? {
    type: "array",
    minItems: 2,
    maxItems: 2,
    items: { type: "integer", minimum: 0 },
    description: "Cell coordinates [column, row] of a control inside a grid."
  };

  controlProps["grid_item_template"] = controlProps["grid_item_template"] ?? {
    type: "string",
    description: "Template control name instantiated for each grid cell."
  };

  controlProps["maximum_grid_items"] = controlProps["maximum_grid_items"] ?? {
    type: "integer",
    minimum: 0,
    description: "Maximum number of items rendered by a grid."
  };

  controlProps["grid_fill_direction"] = controlProps["grid_fill_direction"] ?? {
    type: "string",
    enum: ["horizontal", "vertical"],
    description: "Direction in which grid cells are populated."
  };

  controlProps["grid_rescaling_type"] = controlProps["grid_rescaling_type"] ?? {
    type: "string",
    enum: ["none", "horizontal", "vertical"],
    description: "Axis along which the grid rescales to fit items."
  };

  controlProps["ignored"] = {
    type: "boolean",
    description: "When true, the control is omitted from the UI tree."
  };

  controlProps["max_size"] = {
    description: "Maximum [width, height] constraint.",
    type: "array",
    minItems: 2,
    maxItems: 2,
    items: SIZE_AXIS_SCHEMA
  };

  controlProps["min_size"] = {
    description: "Minimum [width, height] constraint.",
    type: "array",
    minItems: 2,
    maxItems: 2,
    items: SIZE_AXIS_SCHEMA
  };

  controlProps["property_bag"] = {
    type: "object",
    description: "Initial binding property values attached to this control."
  };

  controlProps["modifications"] = {
    type: "array",
    description: "UI modification operations applied to inherited controls."
  };

  return {
    $schema: "http://json-schema.org/draft-07/schema#",
    title: "Minecraft Bedrock JSON UI",
    type: "object",
    properties: {
      namespace: {
        type: "string",
        description: "Namespace identifier for controls in this UI file."
      }
    },
    patternProperties: {
      "^\\$": {
        description: "Top level JSON UI variable."
      }
    },
    additionalProperties: {
      $ref: "#/$defs/control"
    },
    $defs: {
      control: {
        type: "object",
        properties: controlProps,
        patternProperties: {
          "^\\$": {
            description: "JSON UI variable declaration or override."
          }
        },
        additionalProperties: true
      },
      binding: {
        type: "object",
        properties: {
          binding_name: {
            type: "string",
            description: "Hardcoded game binding property name (e.g. #title_text)."
          },
          binding_type: {
            type: "string",
            enum: ["global", "view", "collection", "collection_details", "none"],
            description: "Evaluation scope of the binding."
          },
          source_property_name: {
            type: "string",
            description: "Source property or expression evaluated by a view binding."
          },
          target_property_name: {
            type: "string",
            description: "Target property written by this binding."
          },
          source_control_name: {
            type: "string",
            description: "Sibling or ancestor control supplying the source property."
          },
          binding_collection_name: {
            type: "string",
            description: "Collection name when binding_type is collection."
          },
          binding_name_override: {
            type: "string",
            description: "Overrides the target property name for a global or collection binding."
          },
          binding_condition: {
            type: "string",
            enum: ["always", "always_when_visible", "visible", "once", "visibility_changed", "none"],
            description: "When the UI engine re-evaluates this binding."
          }
        },
        additionalProperties: true
      }
    }
  };
}
