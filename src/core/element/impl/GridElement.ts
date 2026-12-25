import { ElementMetadata, ElementType } from "../base/ElementType";
import { PropertySchema } from "../../property/PropertySchema";
import { CommonProperties } from "../../property/CommonProperties";

export class GridElement extends ElementType {
  public metadata(): ElementMetadata {
    return {
      id: "grid",
      label: "Grid",
      icon: "grid",
      category: "container",
      jsonUiType: "grid",
      acceptsChildren: true,
      defaultName: "grid"
    };
  }

  public schema(): PropertySchema {
    return CommonProperties.base()
      .add({
        key: "grid_dimensions",
        label: "Dimensions",
        kind: "vec2",
        group: "Grid",
        default: [3, 2],
        description: "Columns and rows of the grid."
      })
      .add({
        key: "grid_item_template",
        label: "Item Template",
        kind: "string",
        group: "Grid",
        default: ""
      })
      .add({
        key: "collection_name",
        label: "Collection Name",
        kind: "string",
        group: "Grid",
        default: ""
      })
      .add({
        key: "maximum_grid_items",
        label: "Max Items",
        kind: "number",
        group: "Grid",
        default: 0,
        min: 0,
        step: 1
      })
      .add({
        key: "grid_fill_direction",
        label: "Fill Direction",
        kind: "enum",
        group: "Grid",
        default: "horizontal",
        options: ["horizontal", "vertical"]
      })
      .add({
        key: "grid_rescaling_type",
        label: "Rescaling Type",
        kind: "enum",
        group: "Grid",
        default: "none",
        options: ["none", "horizontal", "vertical"]
      });
  }

  public renderHint(): { background?: string; border?: string; label?: string } {
    return {
      background: "rgba(70,180,150,0.06)",
      border: "1px dashed rgba(100,210,180,0.4)",
      label: "Grid"
    };
  }

  public toJsonUi(properties: Record<string, unknown>): Record<string, unknown> {
    const out = super.toJsonUi(properties);
    const maxItems = out["maximum_grid_items"];
    if (typeof maxItems === "number" && maxItems <= 0) delete out["maximum_grid_items"];
    if (out["grid_rescaling_type"] === "none") delete out["grid_rescaling_type"];
    return out;
  }
}
