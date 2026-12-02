"""Made-up test buildings for AlmostCAD 0.105.0 (BUILDING: open architect models). No job data: a two-storey
"Sample Office" invented here, written the way Revit's IFC export writes things (Family:Type names, room number in
Name and room name in LongName, cleaned wall joins as polyline profiles, mapped door bodies, a Mark in an
"Identity Data" property set, ceilings as IfcCovering CEILING with no link to their room).
Usage: python3 -I make_fixtures.py <out folder>   -> sample-office-ifc4-mm.ifc, sample-office-ifc2x3-ft.ifc, stair-straight-ifc4-mm.ifc
(the last: two levels and one straight-run IfcStair, written the way Revit writes it: the stair with one IfcStairFlight in it)"""
import sys, time, ifcopenshell, ifcopenshell.guid

MM = 1.0
def build(schema, unit, stair=False):  # unit 'mm' or 'ft'; stair=True: a tiny building with one straight stair (never part of the sample office)
    f = ifcopenshell.file(schema=schema)
    S = (1.0 if unit == 'mm' else 1 / 304.8)  # model numbers below are in mm; S scales them to the file's unit
    L = lambda v: float(v) * S
    four = schema == 'IFC4'
    g = lambda: ifcopenshell.guid.new()
    # owner history (IFC2X3 needs it on every rooted entity; IFC4 writes it too)
    org = f.create_entity('IfcOrganization', Name='Fixture Org')
    person = f.create_entity('IfcPerson', FamilyName='Fixture')
    po = f.create_entity('IfcPersonAndOrganization', ThePerson=person, TheOrganization=org)
    app = f.create_entity('IfcApplication', ApplicationDeveloper=org, Version='1', ApplicationFullName='AlmostCAD test fixtures', ApplicationIdentifier='ac-fixtures')
    oh = f.create_entity('IfcOwnerHistory', OwningUser=po, OwningApplication=app, ChangeAction='NOCHANGE', CreationDate=int(time.mktime((2026, 11, 10, 0, 0, 0, 0, 0, 0))))
    R = lambda cls, **kw: f.create_entity(cls, GlobalId=g(), OwnerHistory=oh, **kw)
    P3 = lambda x, y, z: f.create_entity('IfcCartesianPoint', Coordinates=(L(x), L(y), L(z)))
    P2 = lambda x, y: f.create_entity('IfcCartesianPoint', Coordinates=(L(x), L(y)))
    D3 = lambda x, y, z: f.create_entity('IfcDirection', DirectionRatios=(float(x), float(y), float(z)))
    D2 = lambda x, y: f.create_entity('IfcDirection', DirectionRatios=(float(x), float(y)))
    A3 = lambda x=0, y=0, z=0, ax=None, ref=None: f.create_entity('IfcAxis2Placement3D', Location=P3(x, y, z), Axis=ax, RefDirection=ref)
    LP = lambda rel, x=0, y=0, z=0, ref=None: f.create_entity('IfcLocalPlacement', PlacementRelTo=rel, RelativePlacement=A3(x, y, z, D3(0, 0, 1) if ref else None, ref))
    # units
    if unit == 'mm':
        lu = f.create_entity('IfcSIUnit', UnitType='LENGTHUNIT', Prefix='MILLI', Name='METRE')
        au = f.create_entity('IfcSIUnit', UnitType='AREAUNIT', Name='SQUARE_METRE')
        vu = f.create_entity('IfcSIUnit', UnitType='VOLUMEUNIT', Name='CUBIC_METRE')
    else:
        m = f.create_entity('IfcSIUnit', UnitType='LENGTHUNIT', Name='METRE')
        m2 = f.create_entity('IfcSIUnit', UnitType='AREAUNIT', Name='SQUARE_METRE')
        m3 = f.create_entity('IfcSIUnit', UnitType='VOLUMEUNIT', Name='CUBIC_METRE')
        dim = lambda a: f.create_entity('IfcDimensionalExponents', a, 0, 0, 0, 0, 0, 0)
        lu = f.create_entity('IfcConversionBasedUnit', Dimensions=dim(1), UnitType='LENGTHUNIT', Name='FOOT', ConversionFactor=f.create_entity('IfcMeasureWithUnit', f.create_entity('IfcLengthMeasure', 0.3048), m))
        au = f.create_entity('IfcConversionBasedUnit', Dimensions=dim(2), UnitType='AREAUNIT', Name='SQUARE FOOT', ConversionFactor=f.create_entity('IfcMeasureWithUnit', f.create_entity('IfcAreaMeasure', 0.09290304), m2))
        vu = f.create_entity('IfcConversionBasedUnit', Dimensions=dim(3), UnitType='VOLUMEUNIT', Name='CUBIC FOOT', ConversionFactor=f.create_entity('IfcMeasureWithUnit', f.create_entity('IfcVolumeMeasure', 0.028316846592), m3))
    ang = f.create_entity('IfcSIUnit', UnitType='PLANEANGLEUNIT', Name='RADIAN')
    units = f.create_entity('IfcUnitAssignment', Units=[lu, au, vu, ang])
    ctx = f.create_entity('IfcGeometricRepresentationContext', ContextIdentifier=None, ContextType='Model', CoordinateSpaceDimension=3, Precision=1e-5, WorldCoordinateSystem=A3(), TrueNorth=D2(0, 1))
    sub = lambda ident, kind, view: f.create_entity('IfcGeometricRepresentationSubContext', ContextIdentifier=ident, ContextType=kind, ParentContext=ctx, TargetView=view)
    body, axisc, foot = sub('Body', 'Model', 'MODEL_VIEW'), sub('Axis', 'Model', 'GRAPH_VIEW'), sub('FootPrint', 'Model', 'PLAN_VIEW')
    proj = R('IfcProject', Name='Sample Office', RepresentationContexts=[ctx], UnitsInContext=units)
    site_pl = LP(None); site = R('IfcSite', Name='Default Site', ObjectPlacement=site_pl, CompositionType='ELEMENT')
    bldg_pl = LP(site_pl); bldg = R('IfcBuilding', Name='Sample Office', ObjectPlacement=bldg_pl, CompositionType='ELEMENT')
    rel = lambda cls, **kw: R(cls, **kw)
    rel('IfcRelAggregates', RelatingObject=proj, RelatedObjects=[site]); rel('IfcRelAggregates', RelatingObject=site, RelatedObjects=[bldg])
    levels = {}
    for name, elev in (('Level 1', 0), ('Level 2', 3657.6), ('Roof', 7315.2)):
        pl = LP(bldg_pl, 0, 0, elev)
        levels[name] = (R('IfcBuildingStorey', Name=name, ObjectPlacement=pl, CompositionType='ELEMENT', Elevation=L(elev)), pl, [])
    rel('IfcRelAggregates', RelatingObject=bldg, RelatedObjects=[v[0] for v in levels.values()])
    shape = lambda reps: f.create_entity('IfcProductDefinitionShape', Representations=reps)
    rep = lambda c, ident, kind, items: f.create_entity('IfcShapeRepresentation', ContextOfItems=c, RepresentationIdentifier=ident, RepresentationType=kind, Items=items)
    poly2 = lambda pts: f.create_entity('IfcPolyline', Points=[P2(*p) for p in pts])
    def prism(pts, depth, z0=0.0):  # an upright extrusion of a closed 2D polyline (mm), from z0 up
        prof = f.create_entity('IfcArbitraryClosedProfileDef', ProfileType='AREA', OuterCurve=poly2(list(pts) + [pts[0]]))
        return f.create_entity('IfcExtrudedAreaSolid', SweptArea=prof, Position=A3(0, 0, z0), ExtrudedDirection=D3(0, 0, 1), Depth=L(depth))
    def psets(obj, sets):
        for sname, props in sets.items():
            hp = []
            for k, v in props.items():
                if isinstance(v, bool): nv = f.create_entity('IfcBoolean', v)
                elif isinstance(v, (int, float)): nv = f.create_entity('IfcLengthMeasure', L(v))
                else: nv = f.create_entity('IfcLabel', v)
                hp.append(f.create_entity('IfcPropertySingleValue', Name=k, NominalValue=nv))
            ps = R('IfcPropertySet', Name=sname, HasProperties=hp)
            rel('IfcRelDefinesByProperties', RelatedObjects=[obj], RelatingPropertyDefinition=ps)
    def qto(obj, name, lengths={}, areas={}):
        q = [f.create_entity('IfcQuantityLength', Name=k, LengthValue=L(v)) for k, v in lengths.items()]
        q += [f.create_entity('IfcQuantityArea', Name=k, AreaValue=(v if unit == 'mm' else v / 0.09290304)) for k, v in areas.items()]  # areas given in m2
        rel('IfcRelDefinesByProperties', RelatedObjects=[obj], RelatingPropertyDefinition=R('IfcElementQuantity', Name=name, Quantities=q))
    if stair:
        # one straight run, 6 ft wide, 12 risers of 6 1/2 in and 11 in treads, going up in +y from Level 1 to Level 2 (3657.6 mm)
        rise, tread, n, wid = 3657.6 / 12, 279.4, 12, 1828.8
        pts = [(0, 0)]
        for i in range(n):
            pts += [(i * tread, (i + 1) * rise), ((i + 1) * tread, (i + 1) * rise)]
        pts = pts[:-1] + [(n * tread - tread, n * rise), (n * tread - tread, 0)]
        st1, spl1, items1 = levels['Level 1']
        sp = LP(spl1, 3000, 1000, 0, D3(0, 1, 0))
        prof = f.create_entity('IfcArbitraryClosedProfileDef', ProfileType='AREA', OuterCurve=poly2(pts + [pts[0]]))
        # the profile is drawn in the stair's own x (along the run) and z (up): turned onto the vertical plane, extruded across the width
        solid = f.create_entity('IfcExtrudedAreaSolid', SweptArea=prof, Position=A3(0, 0, 0, D3(0, -1, 0), D3(1, 0, 0)), ExtrudedDirection=D3(0, 0, 1), Depth=L(wid))
        flight = R('IfcStairFlight', Name='Stair:Straight Run 6 ft:520002', ObjectPlacement=LP(sp, 0, 0, 0, None), Representation=shape([rep(body, 'Body', 'SweptSolid', [solid])]), Tag='520002', NumberOfRisers=n, NumberOfTreads=n - 1, RiserHeight=L(rise), TreadLength=L(tread))
        st = R('IfcStair', Name='Stair:Straight Run 6 ft:520001', ObjectPlacement=sp, Tag='520001', **({'PredefinedType': 'STRAIGHT_RUN_STAIR'} if four else {'ShapeType': 'STRAIGHT_RUN_STAIR'}))
        rel('IfcRelAggregates', RelatingObject=st, RelatedObjects=[flight])
        psets(st, {'Pset_StairCommon': {'Reference': 'Straight Run 6 ft', 'NumberOfRiser': n, 'NumberOfTreads': n - 1}})
        rel('IfcRelContainedInSpatialStructure', RelatingStructure=st1, RelatedElements=[st])
        return f
    mats = {}
    typed = {}  # type -> its occurrences (one IfcRelDefinesByType per type)
    ftypes = {}
    def mat(name):
        if name not in mats: mats[name] = f.create_entity('IfcMaterial', Name=name)
        return mats[name]
    wtypes = {}
    def wall_type(name, layers):
        if name in wtypes: return wtypes[name]
        ml = [f.create_entity('IfcMaterialLayer', Material=mat(m), LayerThickness=L(t)) for m, t in layers]
        ls = f.create_entity('IfcMaterialLayerSet', MaterialLayers=ml, LayerSetName=name.split(':')[-1])
        wt = R('IfcWallType', Name=name, PredefinedType='STANDARD')
        if four: rel('IfcRelAssociatesMaterial', RelatedObjects=[wt], RelatingMaterial=ls)
        wtypes[name] = (wt, ls, sum(t for _, t in layers)); return wtypes[name]
    wall_cls = 'IfcWall' if four else 'IfcWallStandardCase'
    def wall(level, tname, layers, a, b, height, body_pts=None, brep_top=None, props=None, rid=None):
        st, spl, items = levels[level]
        wt, ls, t = wall_type(tname, layers)
        import math
        dx, dy = b[0] - a[0], b[1] - a[1]; ln = math.hypot(dx, dy); ux, uy = dx / ln, dy / ln
        pl = LP(spl, a[0], a[1], 0, D3(ux, uy, 0))
        axis = rep(axisc, 'Axis', 'Curve2D', [poly2([(0, 0), (ln, 0)])])
        s0, s1 = body_pts if body_pts else (0, ln)  # the body's extent along the axis (cleaned joins)
        h = t / 2
        if brep_top is None:
            solid = prism([(s0, -h), (s1, -h), (s1, h), (s0, h)], height)
            reps = [axis, rep(body, 'Body', 'SweptSolid', [solid])]
        else:  # an edited body: the top slopes from `height` at the start to `brep_top` at the end (a faceted B-rep)
            hz = lambda s: height + (brep_top - height) * (s - s0) / (s1 - s0)
            v = {k: P3(*p) for k, p in {'a': (s0, -h, 0), 'b': (s1, -h, 0), 'c': (s1, h, 0), 'd': (s0, h, 0),
                                        'A': (s0, -h, hz(s0)), 'B': (s1, -h, hz(s1)), 'C': (s1, h, hz(s1)), 'D': (s0, h, hz(s0))}.items()}
            face = lambda ks: f.create_entity('IfcFace', Bounds=[f.create_entity('IfcFaceOuterBound', Bound=f.create_entity('IfcPolyLoop', Polygon=[v[k] for k in ks]), Orientation=True)])
            shell = f.create_entity('IfcClosedShell', CfsFaces=[face('adcb'), face('ABCD'), face('abBA'), face('bcCB'), face('cdDC'), face('daAD')])
            reps = [axis, rep(body, 'Body', 'Brep', [f.create_entity('IfcFacetedBrep', Outer=shell)])]
        w = R(wall_cls, Name=f'{tname}:{rid}', ObjectPlacement=pl, Representation=shape(reps), Tag=str(rid))
        usage = f.create_entity('IfcMaterialLayerSetUsage', ForLayerSet=ls, LayerSetDirection='AXIS2', DirectionSense='POSITIVE', OffsetFromReferenceLine=L(-h))
        rel('IfcRelAssociatesMaterial', RelatedObjects=[w], RelatingMaterial=usage)
        typed.setdefault(wt, []).append(w)
        psets(w, {'Pset_WallCommon': dict({'Reference': tname.split(':')[-1], 'IsExternal': False, 'LoadBearing': False}, **(props or {}))})
        qto(w, 'Qto_WallBaseQuantities', {'Length': ln, 'Height': height, 'Width': t})
        items.append(w); return (w, pl, ln, t, (ux, uy), a)
    def opening_in(wallinfo, s, width, height, sill=0.0):
        w, wpl, ln, t, u, a = wallinfo
        opl = LP(wpl, s, 0, sill)
        solid = prism([(0, -t), (width, -t), (width, t), (0, t)], height)
        o = R('IfcOpeningElement', Name='Opening', ObjectPlacement=opl, Representation=shape([rep(body, 'Body', 'SweptSolid', [solid])]))
        rel('IfcRelVoidsElement', RelatingBuildingElement=w, RelatedOpeningElement=o)
        return o
    maps = {}
    def mapped(key, width, depth, height):  # a door / window body as an IFC exporter writes it: a mapped item
        if key not in maps:
            inner = rep(body, 'Body', 'SweptSolid', [prism([(0, -depth / 2), (width, -depth / 2), (width, depth / 2), (0, depth / 2)], height)])
            maps[key] = f.create_entity('IfcRepresentationMap', MappingOrigin=A3(), MappedRepresentation=inner)
        op = f.create_entity('IfcCartesianTransformationOperator3D', LocalOrigin=P3(0, 0, 0))
        return rep(body, 'Body', 'MappedRepresentation', [f.create_entity('IfcMappedItem', MappingSource=maps[key], MappingTarget=op)])
    def filler(level, cls, wallinfo, s, width, height, sill, tname, rid, mark, props):
        st, spl, items = levels[level]
        w, wpl, ln, t, (ux, uy), a = wallinfo
        o = opening_in(wallinfo, s, width, height, sill)
        x, y = a[0] + ux * s, a[1] + uy * s
        pl = LP(spl, x, y, sill, D3(ux, uy, 0))
        kw = dict(Name=f'{tname}:{rid}', ObjectPlacement=pl, Representation=shape([mapped(tname, width, t, height)]), Tag=str(rid), OverallHeight=L(height), OverallWidth=L(width))
        if four and cls == 'IfcDoor': kw.update(PredefinedType='DOOR', OperationType='SINGLE_SWING_LEFT')
        if four and cls == 'IfcWindow': kw.update(PredefinedType='WINDOW', PartitioningType='SINGLE_PANEL')
        e = R(cls, **kw)
        rel('IfcRelFillsElement', RelatingOpeningElement=o, RelatedBuildingElement=e)
        common = 'Pset_DoorCommon' if cls == 'IfcDoor' else 'Pset_WindowCommon'
        psets(e, {common: dict({'Reference': tname.split(':')[-1]}, **props), 'Identity Data': {'Mark': mark}})
        if tname in ftypes: ty = ftypes[tname]
        elif four:
            ty = R('IfcDoorType' if cls == 'IfcDoor' else 'IfcWindowType', Name=tname, PredefinedType='DOOR' if cls == 'IfcDoor' else 'WINDOW',
                   **({'OperationType': 'SINGLE_SWING_LEFT'} if cls == 'IfcDoor' else {'PartitioningType': 'SINGLE_PANEL'}))
        else:
            ty = R('IfcDoorStyle' if cls == 'IfcDoor' else 'IfcWindowStyle', Name=tname, ConstructionType='NOTDEFINED', OperationType='SINGLE_SWING_LEFT' if cls == 'IfcDoor' else 'SINGLE_PANEL', ParameterTakesPrecedence=False, Sizeable=False)
        ftypes[tname] = ty
        typed.setdefault(ty, []).append(e)
        items.append(e); return e
    def simple(level, cls, pts, depth, z0=0.0, name=None, extra=None, rep_kind='SweptSolid', container=True):
        st, spl, items = levels[level]
        e = R(cls, Name=name, ObjectPlacement=LP(spl), Representation=shape([rep(body, 'Body', rep_kind, [prism(pts, depth, z0)])]), **(extra or {}))
        if container: items.append(e)
        return e
    def space(level, number, name, pts, height):
        st, spl, items = levels[level]
        kw = dict(Name=number, LongName=name, ObjectPlacement=LP(spl), Representation=shape([rep(body, 'Body', 'SweptSolid', [prism(pts, height)])]), CompositionType='ELEMENT')
        if not four: kw['InteriorOrExteriorSpace'] = 'INTERNAL'
        sp = R('IfcSpace', **kw)
        rel('IfcRelAggregates', RelatingObject=st, RelatedObjects=[sp])
        import math
        area = 0.5 * abs(sum(pts[i][0] * pts[(i + 1) % len(pts)][1] - pts[(i + 1) % len(pts)][0] * pts[i][1] for i in range(len(pts)))) / 1e6  # m2
        qto(sp, 'Qto_SpaceBaseQuantities', {'Height': height}, {'NetFloorArea': area})  # area in m2
        return sp
    # ---- Level 1: 40' x 30' box of 8" CMU (south / north walls run over the corners, east / west butt between them)
    W, D = 12192.0, 9144.0
    cmu = ('Basic Wall:Exterior - 8" CMU', [('Concrete Masonry Unit', 203.2)])
    stud6 = ('Basic Wall:W2 - 6" Metal Stud', [('Gypsum Wall Board', 15.875), ('Metal Stud Layer', 152.4), ('Gypsum Wall Board', 15.875)])
    part = ('Basic Wall:W1 - 4 7/8" Partition', [('Gypsum Wall Board', 15.875), ('Metal Stud Layer', 92.075), ('Gypsum Wall Board', 15.875)])
    h1 = 3657.6
    ext = lambda lv, a, b, ids, body_pts=None, **kw: wall(lv, *cmu, a, b, h1, body_pts=body_pts, props={'IsExternal': True}, rid=ids, **kw)
    s1 = ext('Level 1', (0, 0), (W, 0), 310001, (-101.6, W + 101.6))
    e1 = ext('Level 1', (W, 0), (W, D), 310002, (101.6, D - 101.6))
    n1 = ext('Level 1', (W, D), (0, D), 310003, (-101.6, W + 101.6))
    w1 = ext('Level 1', (0, D), (0, 0), 310004, (101.6, D - 101.6), brep_top=h1 + 609.6)  # the edited one: a sloped top (parapet)
    i1 = wall('Level 1', *stud6, (7315.2, 101.6), (7315.2, D - 101.6), h1, props={'FireRating': '2 HR'}, rid=310005)
    filler('Level 1', 'IfcDoor', s1, 3048.0, 914.4, 2133.6, 0.0, 'Single-Flush:36" x 84"', 320001, 'D-1', {'IsExternal': True})
    filler('Level 1', 'IfcDoor', i1, 4470.4, 914.4, 2133.6, 0.0, 'Single-Flush:36" x 84"', 320002, 'D-2', {'FireRating': '90 MIN'})
    filler('Level 1', 'IfcWindow', s1, 9144.0, 1219.2, 1219.2, 914.4, 'Fixed:48" x 48"', 330001, 'W-1', {'IsExternal': True})
    filler('Level 1', 'IfcWindow', n1, 9144.0, 1219.2, 1219.2, 914.4, 'Fixed:48" x 48"', 330002, 'W-2', {'IsExternal': True})
    r101 = [(101.6, 101.6), (7315.2 - 92.075, 101.6), (7315.2 - 92.075, D - 101.6), (101.6, D - 101.6)]
    r102 = [(7315.2 + 92.075, 101.6), (W - 101.6, 101.6), (W - 101.6, D - 101.6), (7315.2 + 92.075, D - 101.6)]
    space('Level 1', '101', 'OFFICE', r101, h1); space('Level 1', '102', 'CONFERENCE', r102, h1)
    simple('Level 1', 'IfcSlab', [(-101.6, -101.6), (W + 101.6, -101.6), (W + 101.6, D + 101.6), (-101.6, D + 101.6)], 152.4, -152.4, 'Floor:Slab on Grade 6":340001', {'PredefinedType': 'FLOOR', 'Tag': '340001'})
    simple('Level 1', 'IfcCovering', r101, 15.875, 2743.2, 'Compound Ceiling:2x2 ACT:350001', {'PredefinedType': 'CEILING', 'Tag': '350001'})
    simple('Level 1', 'IfcCovering', r102, 15.875, 2438.4, 'Compound Ceiling:2x2 ACT:350002', {'PredefinedType': 'CEILING', 'Tag': '350002'})
    furn = 'IfcFurniture' if four else 'IfcFurnishingElement'
    simple('Level 1', furn, [(1000, 1000), (2524, 1000), (2524, 1762), (1000, 1762)], 762, 0, 'Desk:60" x 30":360001', {'Tag': '360001'})
    # grids (Level 1): A B C along x, 1 2 along y
    gax = lambda tag, a, b: f.create_entity('IfcGridAxis', AxisTag=tag, AxisCurve=poly2([a, b]), SameSense=True)
    U = [gax('A', (0, -1524), (0, D + 1524)), gax('B', (7315.2, -1524), (7315.2, D + 1524)), gax('C', (W, -1524), (W, D + 1524))]
    V = [gax('1', (-1524, 0), (W + 1524, 0)), gax('2', (-1524, D), (W + 1524, D))]
    gcurves = f.create_entity('IfcGeometricCurveSet', Elements=[a.AxisCurve for a in U + V])
    grid = R('IfcGrid', Name='Grid', ObjectPlacement=LP(levels['Level 1'][1]), Representation=shape([rep(foot, 'FootPrint', 'GeometricCurveSet', [gcurves])]), UAxes=U, VAxes=V)
    levels['Level 1'][2].append(grid)
    # ---- Level 2: the same box, a partition with a cased opening (no door), an open office with no ceiling
    s2 = ext('Level 2', (0, 0), (W, 0), 410001, (-101.6, W + 101.6)); ext('Level 2', (W, 0), (W, D), 410002, (101.6, D - 101.6))
    n2 = ext('Level 2', (W, D), (0, D), 410003, (-101.6, W + 101.6)); ext('Level 2', (0, D), (0, 0), 410004, (101.6, D - 101.6))
    i2 = wall('Level 2', *part, (7315.2, 101.6), (7315.2, D - 101.6), h1, rid=410005)
    opening_in(i2, 3962.4, 1219.2, 2133.6)  # a cased opening: an opening with nothing filling it
    filler('Level 2', 'IfcWindow', n2, 3048.0, 1219.2, 1219.2, 914.4, 'Fixed:48" x 48"', 430001, 'W-3', {'IsExternal': True})
    r201 = [(101.6, 101.6), (7315.2 - 61.9125, 101.6), (7315.2 - 61.9125, D - 101.6), (101.6, D - 101.6)]
    r202 = [(7315.2 + 61.9125, 101.6), (W - 101.6, 101.6), (W - 101.6, D - 101.6), (7315.2 + 61.9125, D - 101.6)]
    space('Level 2', '201', 'OPEN OFFICE', r201, h1); space('Level 2', '202', 'STORAGE', r202, h1)
    simple('Level 2', 'IfcSlab', [(-101.6, -101.6), (W + 101.6, -101.6), (W + 101.6, D + 101.6), (-101.6, D + 101.6)], 152.4, -152.4, 'Floor:Composite Deck 6":440001', {'PredefinedType': 'FLOOR', 'Tag': '440001'})
    simple('Level 2', 'IfcCovering', r202, 15.875, 2743.2, 'Compound Ceiling:2x2 ACT:450001', {'PredefinedType': 'CEILING', 'Tag': '450001'})
    col_extra = {'Tag': '460001', **({'PredefinedType': 'COLUMN'} if four else {})}
    simple('Level 2', 'IfcColumn', [(3505.2, 4419.6), (3810.0, 4419.6), (3810.0, 4724.4), (3505.2, 4724.4)], h1 - 304.8, 0, 'Concrete-Rectangular-Column:12 x 12:460001', col_extra)
    # a beam: an I-shaped profile swept along x under the roof (steel is written as I-shape profile extrusions)
    st2, spl2, items2 = levels['Level 2']
    ip = f.create_entity('IfcIShapeProfileDef', ProfileType='AREA', Position=f.create_entity('IfcAxis2Placement2D', Location=P2(0, 0)), OverallWidth=L(165.0), OverallDepth=L(300.0), WebThickness=L(6.0), FlangeThickness=L(10.0))
    bsolid = f.create_entity('IfcExtrudedAreaSolid', SweptArea=ip, Position=A3(0, 0, 0), ExtrudedDirection=D3(0, 0, 1), Depth=L(W - 406.4))
    bpl = f.create_entity('IfcLocalPlacement', PlacementRelTo=spl2, RelativePlacement=A3(203.2, 4572.0, h1 - 150.0, D3(1, 0, 0), D3(0, 1, 0)))
    beam = R('IfcBeam', Name='Steel Beam:B1:470001', ObjectPlacement=bpl, Representation=shape([rep(body, 'Body', 'SweptSolid', [bsolid])]), Tag='470001', **({'PredefinedType': 'BEAM'} if four else {}))
    items2.append(beam)
    simple('Level 2', 'IfcCurtainWall', [(8000, -400), (11000, -400), (11000, -350), (8000, -350)], 3000, 300, 'Curtain Wall:Storefront:480001', {'Tag': '480001'})
    # ---- Roof: a flat roof (IfcRoof made of one IfcSlab ROOF) and a railing (stays a shape)
    stR, splR, itemsR = levels['Roof']
    roof_kw = {'PredefinedType': 'FLAT_ROOF'} if four else {'ShapeType': 'FLAT_ROOF'}
    roof = R('IfcRoof', Name='Basic Roof:Flat 10":490001', ObjectPlacement=LP(splR), Tag='490001', **roof_kw)
    rslab = simple('Roof', 'IfcSlab', [(-101.6, -101.6), (W + 101.6, -101.6), (W + 101.6, D + 101.6), (-101.6, D + 101.6)], 254.0, 0, 'Basic Roof:Flat 10":490001', {'PredefinedType': 'ROOF'}, container=False)
    rel('IfcRelAggregates', RelatingObject=roof, RelatedObjects=[rslab]); itemsR.append(roof)
    simple('Roof', 'IfcRailing', [(0, D - 150), (W, D - 150), (W, D - 100), (0, D - 100)], 1066.8, 254, 'Railing:Guardrail 42":495001', {'Tag': '495001'})
    for t, objs in typed.items(): rel('IfcRelDefinesByType', RelatedObjects=objs, RelatingType=t)
    for name, (st, pl, items) in levels.items():
        if items: rel('IfcRelContainedInSpatialStructure', RelatingStructure=st, RelatedElements=items)
    return f

out = sys.argv[1]
build('IFC4', 'mm').write(f'{out}/sample-office-ifc4-mm.ifc')
build('IFC2X3', 'ft').write(f'{out}/sample-office-ifc2x3-ft.ifc')
build('IFC4', 'mm', stair=True).write(f'{out}/stair-straight-ifc4-mm.ifc')
print('written')
