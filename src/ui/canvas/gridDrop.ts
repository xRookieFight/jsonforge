import { Container } from "../../core/di/Container";
import { ElementNode } from "../../core/element/ElementNode";
import { PropertyValue } from "../../core/property/base/PropertyType";
import { ProjectService } from "../../core/services/ProjectService";
import { HistoryService } from "../../core/services/HistoryService";
import {
  ResolvedBox,
  findGridOccupant,
  firstFreeGridCell,
  gridCellAtPoint,
  gridDimensions
} from "../../core/layout";

/**
 * Drops a dragged element id onto a grid container at the pointer's cell
 * (or the first free cell if the hovered cell is already occupied).
 */
export function dropElementIntoGrid(
  gridNode: ElementNode,
  gridBox: ResolvedBox,
  draggedId: string,
  clientX: number,
  clientY: number,
  elementRect: DOMRect,
  refreshFromServices: () => void
): boolean {
  if (gridNode.typeId !== "grid" || !draggedId || draggedId === gridNode.id) return false;
  const project = Container.resolve<ProjectService>(ProjectService.NAME);
  if (!project.hasProject()) return false;
  const dragged = project.findNode(draggedId);
  if (!dragged || !dragged.parent) return false;
  if (gridNode.path().includes(dragged)) return false;

  const [cols, rows] = gridDimensions(gridNode);
  const relX = elementRect.width > 0 ? ((clientX - elementRect.left) / elementRect.width) * gridBox.width : 0;
  const relY = elementRect.height > 0 ? ((clientY - elementRect.top) / elementRect.height) * gridBox.height : 0;
  const [hoverCol, hoverRow] = gridCellAtPoint(
    { x: 0, y: 0, width: gridBox.width, height: gridBox.height },
    cols,
    rows,
    relX,
    relY
  );

  const occupant = findGridOccupant(gridNode, hoverCol, hoverRow, dragged.id);
  const targetCell: [number, number] = occupant ? firstFreeGridCell(gridNode) : [hoverCol, hoverRow];
  const prevParent = dragged.parent;
  const prevIndex = prevParent.children.indexOf(dragged);
  const prevGridPos = dragged.properties["grid_position"] as PropertyValue | undefined;

  const history = Container.resolve<HistoryService>(HistoryService.NAME);
  history.execute({
    label: "Drop into Grid",
    apply: () => {
      if (prevParent !== gridNode) {
        prevParent.removeChild(dragged);
        gridNode.addChild(dragged);
      }
      dragged.properties["grid_position"] = targetCell;
      project.markDirty();
    },
    revert: () => {
      if (prevParent !== gridNode) {
        gridNode.removeChild(dragged);
        prevParent.addChild(dragged, prevIndex);
      }
      if (prevGridPos === undefined) delete dragged.properties["grid_position"];
      else dragged.properties["grid_position"] = prevGridPos;
      project.markDirty();
    }
  });
  refreshFromServices();
  return true;
}
