// The building engine's entry for AlmostCAD (checked in; tools/vendor-bim.mjs bundles it into vendor/bim/bim.js).
// What the BUILDING workspace uses of the engine, and nothing else: install() puts the architecture and structure
// packs in (without it every product stays a linked shape), and the engine's own reading, planning, solids and IFC
// writer are re-exported by name. "@permitzip/bim-kernel/drawing/solids", "@permitzip/bim-ifc/import/geometry" and "@permitzip/bim-kernel/spaces/boundaries/room-at" are
// aliases the vendor tool adds (those files are not in the packages' exports).
import { installFirstPartyPacks, activePackSet, withModelStatePacks } from "@permitzip/bim-kernel/packs";
import { ARCHITECTURE_PACK } from "@permitzip/bim-pack-architecture";
import { STRUCTURAL_PACK } from "@permitzip/bim-pack-structural";

export {
  planCommit, commandSchema, withUpgradePolicy, DEFAULT_SETTINGS, asRevision, planIfcImport, IFC_IMPORT_RULE_POINT,
  landImport, landImportChunk, ceilingHeightAt, ceilingHeightAtPoint, importElementId,
  OPENING_SILL_KEY, verticalPrism, rectangleAxis, outlineArea, outlineCentre, roundPlan,
  planGraphicsContext, planGraphicsOf, graphicSegments, lineJoinsOf, starterElementTypes,
  previewRoomFromWalls, noRoomWords, boundingElementWords, spaceAt,
} from "@permitzip/bim-kernel";
export { roomAt } from "@permitzip/bim-kernel/spaces/boundaries/room-at";
export { FIRE_RESISTANCE_KEY, DOOR_FIRE_RATING_KEY, ratingHours, DOOR_OPERATION_KEY, stairGeometry } from "@permitzip/bim-pack-architecture";
export { activePackSet, withModelStatePacks };
export { elementSolid } from "@permitzip/bim-kernel/drawing/solids";
export { readIfcSource, readStep, GeometryReader, exportIfc, importIfc, lengthScale, hostFrame, boundsOf } from "@permitzip/bim-ifc";
export { apply, compose } from "@permitzip/bim-ifc/import/geometry";

/** Put the architecture and structure packs in. Once; calling again does nothing. */
let installed = false;
export function install(): void {
  if (installed) return;
  installFirstPartyPacks([ARCHITECTURE_PACK, STRUCTURAL_PACK]);
  installed = true;
}
