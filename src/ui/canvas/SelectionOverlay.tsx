import { CSSProperties, useEffect, useRef, useState } from "react";
import { Container } from "../../core/di/Container";
import { ProjectService } from "../../core/services/ProjectService";
import { useProjectStore } from "../../state/projectStore";
import {
  ResolvedBox,
  anchorsOfNode,
  computeBox,
  computeResize,
  findGridOccupant,
  gridCellAtPoint,
  gridCellBox,
  gridDimensions,
  offsetOfNode,
  planGridMove,
  resolveAbsoluteBox,
  sizeOfNode
} from "../../core/layout";
import { ElementNode } from "../../core/element/ElementNode";
import { useEditorStore } from "../../state/editorStore";
import { dragPointer } from "./dragPointer";
import { PropertyEntry, TEXTURE_MIME, TEXTURE_SLOTS, applyTexture } from "./textureDrop";
import { setGridDragHighlight } from "./gridDragState";
import { dropElementIntoGrid } from "./gridDrop";

interface Props {
  rootBox: ResolvedBox;
}

interface Handle {
  id: string;
  axis: "x" | "y" | "xy";
  cursor: string;
  dx: -1 | 0 | 1;
  dy: -1 | 0 | 1;
}

const HANDLES: Handle[] = [
  { id: "tl", axis: "xy", cursor: "nwse-resize", dx: -1, dy: -1 },
  { id: "tm", axis: "y", cursor: "ns-resize", dx: 0, dy: -1 },
  { id: "tr", axis: "xy", cursor: "nesw-resize", dx: 1, dy: -1 },
  { id: "ml", axis: "x", cursor: "ew-resize", dx: -1, dy: 0 },
  { id: "mr", axis: "x", cursor: "ew-resize", dx: 1, dy: 0 },
  { id: "bl", axis: "xy", cursor: "nesw-resize", dx: -1, dy: 1 },
  { id: "bm", axis: "y", cursor: "ns-resize", dx: 0, dy: 1 },
  { id: "br", axis: "xy", cursor: "nwse-resize", dx: 1, dy: 1 }
];

export function SelectionOverlay({ rootBox }: Props) {
  const version = useProjectStore(s => s.version);
  const primary = useProjectStore(s => s.primarySelection);
  const setProperty = useProjectStore(s => s.setProperty);
  const setPropertyLive = useProjectStore(s => s.setPropertyLive);
  const commitPropertyBatch = useProjectStore(s => s.commitPropertyBatch);
  const refreshFromServices = useProjectStore(s => s.refreshFromServices);
  const zoom = useEditorStore(s => s.zoom);
  const uiScale = useEditorStore(s => s.uiScale);
  const snapToGrid = useEditorStore(s => s.snapToGrid);
  const gridSize = useEditorStore(s => s.gridSize);
  const viewMode = useEditorStore(s => s.viewMode);

  const [box, setBox] = useState<ResolvedBox | null>(null);
  const [node, setNode] = useState<ElementNode | null>(null);
  const shellRef = useRef<HTMLDivElement>(null);
  const targetOrigin = useRef<[number, number]>([0, 0]);

  useEffect(() => {
    if (!primary) {
      setBox(null);
      setNode(null);
      return;
    }
    const project = Container.resolve<ProjectService>(ProjectService.NAME);
    if (!project.hasProject()) return;
    const root = project.getRoot();
    const found = root.findById(primary);
    if (!found) {
      setBox(null);
      setNode(null);
      return;
    }
    setNode(found);
    setBox(resolveAbsoluteBox(root, found, rootBox));
  }, [primary, version, rootBox]);

  const pixelsPerUnit = zoom * uiScale;

  const snap = (value: number): number => {
    if (!snapToGrid || gridSize <= 0) return Math.round(value);
    return Math.round(value / gridSize) * gridSize;
  };

  /**
   * Preview of a gesture painted directly onto the DOM so dragging stays smooth,
   * while the store receives a single commit when the pointer releases.
   */
  const previewBox = (visualDelta: [number, number], size: [number, number] | null): void => {
    const shell = shellRef.current;
    if (!shell || !box) return;
    const target = shell.parentElement?.querySelector<HTMLElement>(`[data-element-id="${node?.id}"]`);

    const left = box.x + visualDelta[0];
    const top = box.y + visualDelta[1];
    shell.style.left = `${left}px`;
    shell.style.top = `${top}px`;
    if (target) {
      target.style.left = `${targetOrigin.current[0] + visualDelta[0]}px`;
      target.style.top = `${targetOrigin.current[1] + visualDelta[1]}px`;
    }

    if (!size) return;
    shell.style.width = `${size[0]}px`;
    shell.style.height = `${size[1]}px`;
    if (target) {
      target.style.width = `${size[0]}px`;
      target.style.height = `${size[1]}px`;
    }
    const handleOffset = 5 / pixelsPerUnit;
    for (const element of shell.querySelectorAll<HTMLElement>(".jf-selection__handle")) {
      const id = element.dataset.handle;
      const handle = HANDLES.find(h => h.id === id);
      if (!handle) continue;
      element.style.left = `${handle.dx === -1 ? -handleOffset : handle.dx === 1 ? size[0] - handleOffset : size[0] / 2 - handleOffset}px`;
      element.style.top = `${handle.dy === -1 ? -handleOffset : handle.dy === 1 ? size[1] - handleOffset : size[1] / 2 - handleOffset}px`;
    }
  };

  const rememberTargetOrigin = (): void => {
    const target = shellRef.current?.parentElement?.querySelector<HTMLElement>(
      `[data-element-id="${node?.id}"]`
    );
    targetOrigin.current = target
      ? [parseFloat(target.style.left || "0"), parseFloat(target.style.top || "0")]
      : [0, 0];
  };

  const startGridChildMove = (e: React.PointerEvent, gridParent: ElementNode) => {
    if (!node || !box || node.locked) return;
    const project = Container.resolve<ProjectService>(ProjectService.NAME);
    const gridBox = resolveAbsoluteBox(project.getRoot(), gridParent, rootBox);
    if (!gridBox) return;

    const id = node.id;
    const [cols, rows] = gridDimensions(gridParent);
    const childSize = sizeOfNode(node);
    const childOffset = offsetOfNode(node);
    const [from, to] = anchorsOfNode(node);
    const startX = e.clientX;
    const startY = e.clientY;
    const startCenterX = box.x + box.width / 2;
    const startCenterY = box.y + box.height / 2;
    let targetCell: [number, number] | null = null;
    rememberTargetOrigin();

    dragPointer(e, {
      move: ev => {
        const dx = (ev.clientX - startX) / pixelsPerUnit;
        const dy = (ev.clientY - startY) / pixelsPerUnit;
        const [col, row] = gridCellAtPoint(gridBox, cols, rows, startCenterX + dx, startCenterY + dy);
        targetCell = [col, row];
        const occupant = findGridOccupant(gridParent, col, row, id);
        setGridDragHighlight({ gridId: gridParent.id, column: col, row, swap: occupant !== null });

        const destCellBox = gridCellBox(gridBox, cols, rows, col, row);
        const snappedBox = computeBox(destCellBox, childSize, childOffset, from, to);
        previewBox([snappedBox.x - box.x, snappedBox.y - box.y], null);
      },
      end: () => {
        setGridDragHighlight(null);
        if (!targetCell) {
          previewBox([0, 0], null);
          return;
        }
        const edits = planGridMove(gridParent, id, targetCell[0], targetCell[1]);
        if (edits.length === 0) {
          previewBox([0, 0], null);
          return;
        }
        const batch: PropertyEntry[] = edits.map(edit => ({
          elementId: edit.elementId,
          key: "grid_position",
          prev: edit.prev ?? null,
          next: edit.next
        }));
        for (const entry of batch) setPropertyLive(entry.elementId, entry.key, entry.next);
        commitPropertyBatch(batch, edits.length > 1 ? "Swap Grid Cells" : "Move Grid Cell");
      }
    });
  };

  const startMove = (e: React.PointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
    if (!node || node.locked || e.button !== 0) return;

    if (node.parent?.typeId === "grid") {
      startGridChildMove(e, node.parent);
      return;
    }

    const id = node.id;
    const origOffset = offsetOfNode(node).slice() as [number, number];
    const startX = e.clientX;
    const startY = e.clientY;
    let last: [number, number] = origOffset;
    rememberTargetOrigin();

    dragPointer(e, {
      move: ev => {
        last = [
          snap(origOffset[0] + (ev.clientX - startX) / pixelsPerUnit),
          snap(origOffset[1] + (ev.clientY - startY) / pixelsPerUnit)
        ];
        previewBox([last[0] - origOffset[0], last[1] - origOffset[1]], null);
      },
      end: () => {
        if (last[0] === origOffset[0] && last[1] === origOffset[1]) return;
        setPropertyLive(id, "offset", last);
        commitPropertyBatch([{ elementId: id, key: "offset", prev: origOffset, next: last }], "Move");
      }
    });
  };

  const startResize = (e: React.PointerEvent, handle: Handle) => {
    e.stopPropagation();
    e.preventDefault();
    if (!node || node.locked || e.button !== 0) return;
    const id = node.id;
    const origSize = sizeOfNode(node).slice() as [number, number];
    const origOffset = offsetOfNode(node).slice() as [number, number];
    const anchorFrom = (node.properties["anchor_from"] as string) ?? "center";
    const parentTypeId = node.parent?.typeId;
    const parentOrientation = node.parent?.properties["orientation"] as string | undefined;
    const startX = e.clientX;
    const startY = e.clientY;
    let lastSize: [number, number] = origSize;
    let lastOffset: [number, number] = origOffset;
    rememberTargetOrigin();

    dragPointer(e, {
      move: ev => {
        const res = computeResize({
          origSize,
          origOffset,
          anchorFrom,
          handle: { dx: handle.dx, dy: handle.dy },
          pointerDelta: [(ev.clientX - startX) / pixelsPerUnit, (ev.clientY - startY) / pixelsPerUnit],
          snap,
          parentTypeId,
          parentOrientation
        });
        lastSize = res.size;
        lastOffset = res.offset;
        previewBox(res.visualDelta, res.size);
      },
      end: () => {
        const sizeChanged = lastSize[0] !== origSize[0] || lastSize[1] !== origSize[1];
        const offsetChanged = lastOffset[0] !== origOffset[0] || lastOffset[1] !== origOffset[1];
        if (!sizeChanged && !offsetChanged) return;
        const entries: PropertyEntry[] = [];
        if (sizeChanged) {
          setPropertyLive(id, "size", lastSize);
          entries.push({ elementId: id, key: "size", prev: origSize, next: lastSize });
        }
        if (offsetChanged) {
          setPropertyLive(id, "offset", lastOffset);
          entries.push({ elementId: id, key: "offset", prev: origOffset, next: lastOffset });
        }
        commitPropertyBatch(entries, "Resize");
      }
    });
  };

  if (!box || !node || viewMode === "preview") return null;

  const locked = node.locked;
  const handleSize = 10 / pixelsPerUnit;
  const isGrid = node.typeId === "grid";
  const [gridCols, gridRows] = isGrid ? gridDimensions(node) : [1, 1];

  const gridControlBtnStyle: CSSProperties = {
    width: 18 / pixelsPerUnit,
    height: 18 / pixelsPerUnit,
    fontSize: 11 / pixelsPerUnit,
    lineHeight: 1,
    padding: 0,
    border: `${1 / pixelsPerUnit}px solid var(--jf-border-strong)`,
    borderRadius: 3 / pixelsPerUnit,
    background: "var(--jf-bg-elev)",
    color: "var(--jf-text)",
    cursor: "pointer",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    pointerEvents: "auto"
  };

  return (
    <div
      className="jf-selection"
      ref={shellRef}
      style={{
        position: "absolute",
        left: box.x,
        top: box.y,
        width: box.width,
        height: box.height,
        pointerEvents: "none"
      }}
    >
      <div
        className="jf-selection__move"
        style={{ position: "absolute", inset: 0, pointerEvents: "auto", cursor: locked ? "default" : "move" }}
        onPointerDown={startMove}
        onDragOver={e => {
          if (TEXTURE_SLOTS[node.typeId] && e.dataTransfer.types.includes(TEXTURE_MIME)) {
            e.preventDefault();
            e.dataTransfer.dropEffect = "copy";
            return;
          }
          if (node.typeId === "grid" && e.dataTransfer.types.includes("text/plain")) {
            e.preventDefault();
            e.dataTransfer.dropEffect = "move";
          }
        }}
        onDrop={e => {
          const key = TEXTURE_SLOTS[node.typeId];
          if (key && e.dataTransfer.types.includes(TEXTURE_MIME)) {
            const name = e.dataTransfer.getData(TEXTURE_MIME);
            if (!name) return;
            e.preventDefault();
            e.stopPropagation();
            applyTexture(node, key, name, setPropertyLive, commitPropertyBatch);
            return;
          }
          if (node.typeId === "grid") {
            const draggedId = e.dataTransfer.getData("text/plain");
            const handled = dropElementIntoGrid(
              node,
              box,
              draggedId,
              e.clientX,
              e.clientY,
              e.currentTarget.getBoundingClientRect(),
              refreshFromServices
            );
            if (handled) {
              e.preventDefault();
              e.stopPropagation();
            }
          }
        }}
      />
      {!locked &&
        HANDLES.map(handle => (
          <div
            key={handle.id}
            className={"jf-selection__handle jf-selection__handle--" + handle.id}
            data-handle={handle.id}
            style={{
              position: "absolute",
              width: handleSize,
              height: handleSize,
              background: "var(--jf-accent)",
              border: `${1 / pixelsPerUnit}px solid #fff`,
              pointerEvents: "auto",
              cursor: handle.cursor,
              left:
                handle.dx === -1
                  ? -handleSize / 2
                  : handle.dx === 1
                    ? box.width - handleSize / 2
                    : box.width / 2 - handleSize / 2,
              top:
                handle.dy === -1
                  ? -handleSize / 2
                  : handle.dy === 1
                    ? box.height - handleSize / 2
                    : box.height / 2 - handleSize / 2
            }}
            onPointerDown={e => startResize(e, handle)}
          />
        ))}
      {isGrid && !locked && (
        <>
          <div
            style={{
              position: "absolute",
              left: box.width + 8 / pixelsPerUnit,
              top: box.height / 2,
              transform: "translateY(-50%)",
              display: "flex",
              flexDirection: "column",
              gap: 3 / pixelsPerUnit,
              pointerEvents: "none"
            }}
          >
            <button
              type="button"
              title={`Add column (${gridCols + 1})`}
              style={gridControlBtnStyle}
              onPointerDown={e => e.stopPropagation()}
              onClick={e => {
                e.stopPropagation();
                setProperty(node.id, "grid_dimensions", [gridCols + 1, gridRows]);
              }}
            >
              +
            </button>
            <button
              type="button"
              title={`Remove column (${Math.max(1, gridCols - 1)})`}
              disabled={gridCols <= 1}
              style={{ ...gridControlBtnStyle, opacity: gridCols <= 1 ? 0.35 : 1 }}
              onPointerDown={e => e.stopPropagation()}
              onClick={e => {
                e.stopPropagation();
                if (gridCols > 1) setProperty(node.id, "grid_dimensions", [gridCols - 1, gridRows]);
              }}
            >
              −
            </button>
          </div>
          <div
            style={{
              position: "absolute",
              left: box.width / 2,
              top: box.height + 8 / pixelsPerUnit,
              transform: "translateX(-50%)",
              display: "flex",
              gap: 3 / pixelsPerUnit,
              pointerEvents: "none"
            }}
          >
            <button
              type="button"
              title={`Add row (${gridRows + 1})`}
              style={gridControlBtnStyle}
              onPointerDown={e => e.stopPropagation()}
              onClick={e => {
                e.stopPropagation();
                setProperty(node.id, "grid_dimensions", [gridCols, gridRows + 1]);
              }}
            >
              +
            </button>
            <button
              type="button"
              title={`Remove row (${Math.max(1, gridRows - 1)})`}
              disabled={gridRows <= 1}
              style={{ ...gridControlBtnStyle, opacity: gridRows <= 1 ? 0.35 : 1 }}
              onPointerDown={e => e.stopPropagation()}
              onClick={e => {
                e.stopPropagation();
                if (gridRows > 1) setProperty(node.id, "grid_dimensions", [gridCols, gridRows - 1]);
              }}
            >
              −
            </button>
          </div>
        </>
      )}
      <div
        className="jf-selection__info"
        style={{
          position: "absolute",
          top: -22 / pixelsPerUnit,
          left: 0,
          background: locked ? "var(--jf-bg-elev)" : "var(--jf-accent)",
          color: locked ? "var(--jf-text-dim)" : "var(--jf-accent-contrast)",
          border: locked ? `${1 / pixelsPerUnit}px solid var(--jf-border-strong)` : "none",
          fontSize: 11 / pixelsPerUnit,
          padding: `${1 / pixelsPerUnit}px ${6 / pixelsPerUnit}px`,
          borderRadius: 3 / pixelsPerUnit,
          pointerEvents: "none",
          whiteSpace: "nowrap"
        }}
      >
        {locked ? "Locked · " : ""}
        {node.name} · {Math.round(box.width)}×{Math.round(box.height)}
        {isGrid ? ` · ${gridCols}×${gridRows}` : ""}
      </div>
    </div>
  );
}
