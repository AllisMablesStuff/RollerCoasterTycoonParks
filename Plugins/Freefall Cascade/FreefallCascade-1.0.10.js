/* Freefall Cascade — OpenRCT2 single-player plugin, v1.0.10
 * Install in the OpenRCT2/plugin directory. Activate from the map menu.
 * No dependencies. Existing rides protected; native no-spend construction.
 */
(function () {
    'use strict';
    var SIZE = 6;
    var TILE = 32;
    var ID = 'rainbow.grassflatten6x6';
    var ACTION = ID + '.apply';
    var HIDE_ACTION = ID + '.hideRow';
    var OVERLAP_ACTION = ID + '.overlapBase';
    var ACCESS_ACTION = ID + '.overlapAccess';
    var PATH_ACTION = ID + '.accessPath';
    var BREAKDOWN_ACTION = ID + '.disableBreakdowns';
    var NO_SPEND = 32; // Native flag: no finance payment and no error popup.
    var GRASS = 'rct2.terrain_surface.grass';

    function available() {
        return network.mode === 'none' && context.mode === 'normal';
    }

    // EntranceElement.object is the entrance TYPE: 2 = park gate.
    // Sequence 0 is its centre. Use the first gate in map row order.
    function entranceHeight() {
        var size = map.size;
        for (var y = 0; y < size.y; y++) {
            for (var x = 0; x < size.x; x++) {
                var elements = map.getTile(x, y).elements;
                for (var i = 0; i < elements.length; i++) {
                    var e = elements[i];
                    if (e.type === 'entrance' && !e.isGhost &&
                        e.object === 2 && e.sequence === 0) {
                        return { x: x, y: y, height: e.baseHeight };
                    }
                }
            }
        }
        return null;
    }

    // Terrain object indices can differ between parks. Never assume grass is 0.
    function grassIndex() {
        var objects = objectManager.getAllObjects('terrain_surface');
        for (var i = 0; i < objects.length; i++) {
            if (objects[i] && objects[i].identifier === GRASS) return objects[i].index;
        }
        return null;
    }

    // The clicked tile is one of the central four. Shift the square inward
    // at map edges; never touch the outer technical border.
    function brush(p) {
        if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return null;
        var size = map.size;
        if (size.x < SIZE + 2 || size.y < SIZE + 2) return null;
        var x = Math.floor(p.x / TILE), y = Math.floor(p.y / TILE);
        if (x < 0 || y < 0 || x >= size.x || y >= size.y) return null;
        return {
            x: Math.max(1, Math.min(x - 2, size.x - SIZE - 1)),
            y: Math.max(1, Math.min(y - 2, size.y - SIZE - 1))
        };
    }

    function preview(e) {
        var b = available() ? brush(e.mapCoords) : null;
        ui.tileSelection.range = b ? {
            leftTop: { x: b.x * TILE, y: b.y * TILE },
            rightBottom: { x: (b.x + SIZE - 1) * TILE, y: (b.y + SIZE - 1) * TILE }
        } : null;
        return b;
    }

    // A tile is safe only if all non-surface elements are scenery.
    // Never modify track, entrances, footpaths, ghost objects or unknown types.
    function eligibleSurface(x, y, allowScenery) {
        var elements = map.getTile(x, y).elements;
        var surface = null;
        for (var i = 0; i < elements.length; i++) {
            var e = elements[i];
            if (e.isGhost) return null;
            if (e.type === 'surface') {
                if (surface) return null;
                surface = e;
            } else if (!allowScenery || (e.type !== 'small_scenery' &&
                e.type !== 'wall' && e.type !== 'large_scenery' && e.type !== 'banner')) return null;
        }
        if (!surface || !surface.hasOwnership) return null;
        var pos = { x: x, y: y };
        if (map.getAllEntitiesOnTile('guest', pos).length ||
            map.getAllEntitiesOnTile('staff', pos).length) return null;
        return surface;
    }

    // Use native removal so multi-tile scenery and associated banners are
    // cleaned up properly. The NO_SPEND flag suppresses both charges and errors.
    // A large object intersecting the brush can disappear in its entirety.
    function clearScenery(x, y) {
        if (!eligibleSurface(x, y, true)) return;
        var tile = map.getTile(x, y);
        var limit = tile.elements.length;
        // Reacquire tile elements after each native action (handles can change).
        // If an action fails to remove anything, stop and leave terrain alone.
        for (var i = 0; i < limit; i++) {
            if (!eligibleSurface(x, y, true)) return;
            var elements = tile.elements;
            var e = null;
            for (var j = 0; j < elements.length; j++) {
                if (elements[j].type !== 'surface') { e = elements[j]; break; }
            }
            if (!e) return;
            var name, args = { x: x * TILE, y: y * TILE, z: e.baseZ, flags: NO_SPEND };
            if (e.type === 'small_scenery') {
                name = 'smallsceneryremove'; args.object = e.object; args.quadrant = e.quadrant;
            } else if (e.type === 'wall') {
                name = 'wallremove'; args.direction = e.direction;
            } else if (e.type === 'large_scenery') {
                name = 'largesceneryremove'; args.direction = e.direction; args.tileIndex = e.sequence;
            } else if (e.type === 'banner') {
                name = 'bannerremove'; args.direction = e.direction;
            } else return;
            var before = elements.length;
            context.executeAction(name, args, function () {});
            if (tile.elements.length >= before) return;
        }
    }

    function flattenTile(x, y, height, grass) {
        var s = eligibleSurface(x, y, false);
        if (!s) return;
        var old = { baseHeight: s.baseHeight, clearanceHeight: s.clearanceHeight,
            slope: s.slope, surfaceStyle: s.surfaceStyle, grassLength: s.grassLength, waterHeight: s.waterHeight };
        try {
            s.waterHeight = 0; // Drain only eligible, owned terrain.
            s.baseHeight = height;
            s.clearanceHeight = height;
            s.slope = 0;
            s.surfaceStyle = grass;
            s.grassLength = 1; // Plain clear grass, not mown.
        } catch (_) {
            // Best-effort restoration for an unexpected setter failure.
            try {
                s.baseHeight = old.baseHeight;
                s.clearanceHeight = old.clearanceHeight;
                s.slope = old.slope;
                s.surfaceStyle = old.surfaceStyle;
                s.grassLength = old.grassLength;
                s.waterHeight = old.waterHeight;
            } catch (_) { /* No error dialog. */ }
        }
    }

    function apply(args) {
        if (!available() || park.getFlag('forbidLandscapeChanges')) return { cost: 0 };
        var size = map.size, height = args.height, grass = grassIndex();
        if (!Number.isInteger(height) || height < 0 || height > 254 || grass === null ||
            !Array.isArray(args.tiles)) return { cost: 0 };
        // Validate the actual park entrance once per action using the recorded gate.
        var gate = args.gate;
        if (!gate || !Number.isInteger(gate.x) || !Number.isInteger(gate.y) ||
            gate.x < 0 || gate.y < 0 || gate.x >= size.x || gate.y >= size.y ||
            !map.getTile(gate.x, gate.y).elements.some(function (e) {
                return e.type === 'entrance' && !e.isGhost && e.object === 2 && e.sequence === 0 && e.baseHeight === height;
            })) return { cost: 0 };
        for (var i = 0; i < args.tiles.length; i++) {
            var p = args.tiles[i];
            if (!p || !Number.isInteger(p.x) || !Number.isInteger(p.y) || p.x < 1 || p.y < 1 ||
                p.x >= size.x - 1 || p.y >= size.y - 1) continue;
            try { clearScenery(p.x, p.y); flattenTile(p.x, p.y, height, grass); }
            catch (_) { /* Skip silently. */ }
        }
        return { cost: 0 };
    }

    function activate() {
        if (!available() || busy) return;
        if (ui.tool && ui.tool.id === ID) { ui.tool.cancel(); return; }
        var last = null, seen = null, gate = null;
        function endStroke() { last = null; seen = null; gate = null; }
        function paint(b) {
            if (!b) { last = null; return; }
            if (busy || !seen || !gate || !available() || park.getFlag('forbidLandscapeChanges') ||
                (context.paused && !cheats.buildInPauseMode)) { last = null; return; }
            var start = last || b;
            var steps = Math.max(Math.abs(b.x - start.x), Math.abs(b.y - start.y), 1);
            var tiles = [];
            // Interpolate each tile along the cursor path, then deduplicate the
            // overlapping 6x6 footprints for the duration of this stroke.
            for (var n = 0; n <= steps; n++) {
                var bx = Math.round(start.x + (b.x - start.x) * n / steps);
                var by = Math.round(start.y + (b.y - start.y) * n / steps);
                for (var dy = 0; dy < SIZE; dy++) for (var dx = 0; dx < SIZE; dx++) {
                    var x = bx + dx, y = by + dy, key = x + ',' + y;
                    if (!seen[key]) { seen[key] = true; tiles.push({ x: x, y: y }); }
                }
            }
            last = b;
            if (tiles.length) context.executeAction(ACTION,
                { tiles: tiles, height: gate.height, gate: { x: gate.x, y: gate.y } }, function () {});
        }
        ui.activateTool({
            id: ID, cursor: 'dig_down', filter: ['terrain', 'water'],
            onMove: function (e) {
                var b = preview(e);
                if (e.isDown) paint(b); else endStroke();
            },
            onDown: function (e) {
                endStroke();
                seen = Object.create(null); gate = entranceHeight();
                paint(preview(e));
            },
            onUp: function () { endStroke(); },
            onFinish: function () { endStroke(); ui.tileSelection.range = null; }
        });
    }

    // A single click creates the full rainbow array, not a drag stroke.
    var ROW_ID = ID + '.row';
    var MARGIN = 2, SPACING = 1, SECTIONS = 8;
    var MAX_RIDES = 240, MAX_DIM = 48;
    var MAX_SQUARE = Math.floor(Math.sqrt(MAX_RIDES));
    // Presets use the original 32 game colours for broad compatibility.
    // Native picker may also offer extended colours on newer installations.
    var PRESETS = [
        {name:'Classic Rainbow', colours:[28,20,17,14,7,5]},
        {name:'Sunset Boulevard', colours:[27,28,20,17,25,5]},
        {name:'Ocean Current', colours:[6,7,8,10,9]},
        {name:'Northern Lights', colours:[6,5,10,14,8]},
        {name:'Cotton Candy', colours:[31,4,8,2]},
        {name:'Neon Arcade', colours:[30,14,17,5,7,20]},
        {name:'Firestorm', colours:[26,28,20,17]},
        {name:'Glacier', colours:[2,8,7,6]},
        {name:'Forest Canopy', colours:[12,13,11,14,15]},
        {name:'Autumn Harvest', colours:[24,23,21,20,18,26]},
        {name:'Desert Mirage', colours:[22,20,19,25,26]},
        {name:'Royal Court', colours:[3,5,18,2]},
        {name:'Candy Shop', colours:[30,25,17,8,4,31]},
        {name:'Tropical Punch', colours:[28,20,17,14,10,30]},
        {name:'Cyberpunk', colours:[0,30,10,5]},
        {name:'Deep Space', colours:[0,3,6,5,8,2]},
        {name:'Midnight Gold', colours:[0,18]},
        {name:'Monochrome', colours:[0,1,2]},
        {name:'Lava and Ice', colours:[28,20,8,6]},
        {name:'Snowfall', colours:[2]}
    ];
    var PALETTE_NAMES = ['Custom'].concat(PRESETS.map(function(p){return p.name;}));
    var COLOR_NAMES = ['Black','Grey','White','Dark Purple','Light Purple','Bright Purple',
        'Dark Blue','Light Blue','Icy Blue','Dark Water','Light Water','Saturated Green',
        'Dark Green','Moss Green','Bright Green','Olive Green','Dark Olive Green',
        'Bright Yellow','Yellow','Dark Yellow','Light Orange','Dark Orange','Light Brown',
        'Saturated Brown','Dark Brown','Salmon Pink','Bordeaux Red','Saturated Red',
        'Bright Red','Dark Pink','Bright Pink','Light Pink','Army Green','Honeydew','Tan',
        'Maroon','Coral Pink','Forest Green','Chartreuse','Hunter Green','Celadon','Lime Green',
        'Sepia','Peach','Periwinkle','Viridian','Seafoam Green','Violet','Lavender','Pastel Orange',
        'Deep Water','Pastel Pink','Umber','Beige','Invisible','Void Background','Gold','Amber',
        'Amethyst','Asparagus','Brown','Burnt Pink','Cactus','Caramel','Copper','Crimson',
        'Darker Water','Emerald','Indigo','Pesto','Pine Green','Ruby','Deep Blue','Silver'];
    function validColour(c) {return Number.isInteger(c) && c>=0 && c<COLOR_NAMES.length && c!==54 && c!==55;}
    function paletteForPreset(index) {
        var colours=PRESETS[index].colours, slots=PRESETS[0].colours.slice();
        colours.forEach(function(c,i){slots[i]=c;});
        return {palette:slots,colourCount:colours.length};
    }
    function presetIndex(s) {
        for(var i=0;i<PRESETS.length;i++) {
            var p=PRESETS[i].colours;
            if(p.length===s.colourCount && p.every(function(c,j){return s.palette[j]===c;})) return i+1;
        }
        return 0;
    }
    function copySettings(s) {return Object.assign({},s,{palette:s.palette.slice()});}
    function defaults() { return Object.assign({columns:24, rows:10, arrangement:0, square:false, wave:0},paletteForPreset(0)); }
    var settings = defaults();
    var WAVE_PATTERNS = ['Column Sweep', 'Row Sweep', 'Diagonal Cascade', 'Outward Ripple', 'Inward Ripple'];
    var ARRANGEMENTS = ['Vertical stripes', 'Horizontal stripes', 'Nested rectangles'];
    function validSettings(s) {
        return Number.isInteger(s.columns) && Number.isInteger(s.rows) &&
            s.columns>=1 && s.columns<=MAX_DIM && s.rows>=1 && s.rows<=MAX_DIM &&
            s.columns*s.rows<=MAX_RIDES && Number.isInteger(s.arrangement) && s.arrangement>=0 && s.arrangement<3 &&
            typeof s.square==='boolean' && (!s.square || s.columns===s.rows) &&
            Number.isInteger(s.wave) && s.wave>=0 && s.wave<WAVE_PATTERNS.length &&
            Number.isInteger(s.colourCount) && s.colourCount>=1 && s.colourCount<=6 &&
            Array.isArray(s.palette) && s.palette.length===6 &&
            [0,1,2,3,4,5].every(function(i){return validColour(s.palette[i]);});
    }
    function colorIndex(col,row,s) {
        var band = s.arrangement===0 ? col : s.arrangement===1 ? row :
            Math.min(col,row,s.columns-1-col,s.rows-1-row);
        return band % s.colourCount;
    }
    // Wave phase is independent of colour and rotates with the logical grid.
    // Rectangular rings use distance to the closest edge; even grids have a
    // central 2x2 core (or central strip for elongated rectangles).
    function waveGroup(col,row,s) {
        var ring=Math.min(col,row,s.columns-1-col,s.rows-1-row);
        var inner=Math.floor((Math.min(s.columns,s.rows)-1)/2);
        switch(s.wave) {
            case 1: return row;
            case 2: return col+row;
            case 3: return inner-ring;
            case 4: return ring;
            default: return col;
        }
    }
    function plotSize(s) {
        return {width:MARGIN*2+3+(s.rows-1)*SPACING, depth:MARGIN*2+5+(s.columns-1)*SPACING};
    }
    var RIDE_TYPE = 12, BASE = 66, SECTION = 67;
    // Native RideStatus: 1 = open, as in the working v14 controller.
    var BUILD_STATUS = 1, BUILD_STATUS_NAME = 'open';
    var busy = false, pathBuildLedger = Object.create(null), pathIssue = "", buildIssue = "";
    var rotation = 0, lastRowCoords = null;

    function planRow(coords) {
        if (!coords || !Number.isFinite(coords.x) || !Number.isFinite(coords.y)) return null;
        if (!validSettings(settings)) return null;
        // Snapshot the configuration in the plan; later UI changes cannot affect a build.
        var config = copySettings(settings), dims = plotSize(config);
        var WIDTH=dims.width, DEPTH=dims.depth;
        var w = rotation % 2 ? DEPTH : WIDTH, h = rotation % 2 ? WIDTH : DEPTH;
        var x = Math.floor(coords.x / TILE) - Math.floor(w / 2);
        var y = Math.floor(coords.y / TILE) - Math.floor(h / 2);
        if (x < 1 || y < 1 || x + w > map.size.x - 1 || y + h > map.size.y - 1) return null;
        var tiles = [], rides = [];
        for (var dy = 0; dy < h; dy++) for (var dx = 0; dx < w; dx++) tiles.push({x:x+dx,y:y+dy});
        // Rotate the entire footprint and color order about its centre.
        for (var j = 0; j < config.columns; j++) for (var i = 0; i < config.rows; i++) {
            var u = MARGIN + 1 + i * SPACING, v = MARGIN + 2 + j * SPACING;
            var px = [u, DEPTH-1-v, WIDTH-1-u, v][rotation];
            var py = [v, u, DEPTH-1-v, WIDTH-1-u][rotation];
            var dx = [0,2,0,-2][rotation], dy = [-2,0,2,0][rotation];
            var ci=colorIndex(j,i,config);
            rides.push({x:x+px,y:y+py,column:j,row:i,group:waveGroup(j,i,config),color:config.palette[ci],name:COLOR_NAMES[config.palette[ci]],direction:(4-rotation)%4,
                entrance:{x:x+px+dx,y:y+py+dy,direction:(5-rotation)%4},
                exit:{x:x+px-dx,y:y+py-dy,direction:(7-rotation)%4}});
        }
        return {x:x,y:y,w:w,h:h,tiles:tiles,rides:rides,config:config};
    }
    function rowPreview(e) {
        lastRowCoords = e && e.mapCoords ? {x:e.mapCoords.x,y:e.mapCoords.y} : null;
        var p = available() ? planRow(lastRowCoords) : null;
        ui.tileSelection.range = p ? {leftTop:{x:p.x*TILE,y:p.y*TILE},rightBottom:{x:(p.x+p.w-1)*TILE,y:(p.y+p.h-1)*TILE}} : null;
        return p;
    }
    function rotateRow() {
        if (!available() || busy || !ui.tool || ui.tool.id !== ROW_ID) return;
        rotation = (rotation + 1) % 4;
        rowPreview({mapCoords:lastRowCoords});
    }
    function canWork() {
        return available() && !park.getFlag('forbidLandscapeChanges') && (!context.paused || cheats.buildInPauseMode);
    }
    // Read scenario research only. A loaded object may have been added by a
    // previous plugin version without being included in the research list.
    // Do not auto-load objects or bypass research in this release.
    function scenarioOffersFreefall(o) {
        try {
            var r=park.research;
            // Older APIs may lack the lists; in that case the normal native
            // ride-create query below is the authority for availability.
            if(!r || !Array.isArray(r.inventedItems) || !Array.isArray(r.uninventedItems))return true;
            var matches=function(item){return item && item.type==='ride' &&
                item.rideType===RIDE_TYPE && item.object===o.index;};
            return r.inventedItems.some(matches)||r.uninventedItems.some(matches)||matches(r.expectedItem);
        } catch (_) {return true;}
    }
    function objectsForRow() {
        var rides = objectManager.getAllObjects('ride').filter(function(o){
            return o && Number.isInteger(o.index) && Array.isArray(o.rideType) &&
                o.rideType.indexOf(RIDE_TYPE)!==-1 && scenarioOffersFreefall(o);
        });
        var ride = rides.find(function(o){return o.identifier==='rct2.ride.ssc1';}) || rides[0];
        var station = objectManager.getAllObjects('station').find(function(o){return o&&Number.isInteger(o.index);});
        var surface = objectManager.getAllObjects('footpath_surface').find(function(o){
            return o && Number.isInteger(o.index) && o.isQueue!==true && o.editorOnly!==true &&
                !/queue|editor/i.test(o.identifier||'');
        });
        var rails = objectManager.getAllObjects('footpath_railings').find(function(o){return o && Number.isInteger(o.index);});
        return {ride:ride?ride.index:null,station:station?station.index:null,
            path:surface?surface.index:null,rails:rails?rails.index:null};
    }
    function placementError(reasons) {
        // One native red dialog per rejected click, never from preview/move.
        // Use the game's explicit NEWLINE format code between short reasons.
        var text=(Array.isArray(reasons)?reasons.join('{NEWLINE}'):String(reasons));
        try {ui.showError('Cannot place',text);} catch (_) {try {console.log('Freefall Cascade: '+text);}catch(_){}}
    }
    function addReason(reasons,text) {
        if(reasons.indexOf(text)===-1)reasons.push(text);
    }
    function explainBlockedTile(p,reasons) {
        // Only called for tiles that fail the same protection check used by
        // terrain construction, so harmless removable scenery is not flagged.
        var es=map.getTile(p.x,p.y).elements, surfaceCount=0, found=false;
        function mark(message){found=true;addReason(reasons,message);}
        es.forEach(function(e){
            if(e.isGhost)mark('Ghost builds');
            if(e.type==='surface'){
                surfaceCount++;
                if(!e.hasOwnership)mark('Unowned land');
            }else if(e.type==='track')mark('Rides in way');
            else if(e.type==='path'||e.type==='footpath')mark('Paths in way');
            else if(e.type==='entrance'){
                if(e.object===2)mark('Park gate');
                else mark('Ride access');
            }else if(['small_scenery','large_scenery','wall','banner'].indexOf(e.type)<0)
                mark('Protected tile');
        });
        if(surfaceCount!==1)mark('Bad terrain');
        var pos={x:p.x,y:p.y};
        if(map.getAllEntitiesOnTile('guest',pos).length || map.getAllEntitiesOnTile('staff',pos).length)
            mark('People in way');
        if(!found)mark('Blocked tile');
    }
    function preflightReasons(plan,coords) {
        var reasons=[];
        if(!available())return ['Solo play only'];
        if(park.getFlag('forbidLandscapeChanges'))addReason(reasons,'No landscaping');
        if(context.paused&&!cheats.buildInPauseMode)addReason(reasons,'Unpause game');
        if(!plan){
            if(!validSettings(settings))addReason(reasons,'Bad settings');
            else if(!coords||!Number.isFinite(coords.x)||!Number.isFinite(coords.y))
                addReason(reasons,'Bad location');
            else addReason(reasons,'Off map');
            return reasons;
        }
        if(!plan.config||!validSettings(plan.config)||!Array.isArray(plan.rides)||
            !Array.isArray(plan.tiles)||plan.rides.length!==plan.config.columns*plan.config.rows){
            addReason(reasons,'Bad settings');return reasons;
        }
        // Gather distinct reasons across the ENTIRE array, including its margin.
        plan.tiles.forEach(function(p){
            if(!p||!Number.isInteger(p.x)||!Number.isInteger(p.y)||p.x<1||p.y<1||p.x>=map.size.x-1||p.y>=map.size.y-1)
                addReason(reasons,'Off map');
            else if(!eligibleSurface(p.x,p.y,true))explainBlockedTile(p,reasons);
        });
        return reasons;
    }
    // Use callbacks and the native query before execute. Never change the cash,
    // no-money flag or research settings. Overlap is scoped separately.
    function native(name, args, callback) {
        args.flags = NO_SPEND;
        try {
            context.queryAction(name, args, function(q) {
                if (!q || q.error || !canWork()) {if(busy)buildIssue=name+' query: '+actionError(q); callback(null); return; }
                try { context.executeAction(name, args, function(r){if(busy && (!r || r.error))buildIssue=name+' execute: '+actionError(r);callback(r && !r.error ? r : null);}); }
                catch (err) {if(busy)buildIssue=name+': '+String(err); callback(null); }
            });
        } catch (err) {if(busy)buildIssue=name+': '+String(err); callback(null); }
    }
    function trackArgs(id, p, z, type) {
        return {ride:id,rideType:RIDE_TYPE,trackType:type,x:p.x*TILE,y:p.y*TILE,z:z,direction:p.direction,brakeSpeed:0,colour:0,seatRotation:4,trackPlaceFlags:0,isFromTrackDesign:false};
    }
    // A single local custom action scopes the clearance override to one base.
    // Local native action callbacks run synchronously. Restore even on failure.
    function overlapBase(args) {
        if (!canWork() || !args || !Array.isArray(args.allowed) || !args.track) return {cost:0, placed:false};
        var a=args.track, x=a.x/TILE, y=a.y/TILE, ride=map.getRide(a.ride);
        if (!ride || ride.type!==RIDE_TYPE || ride.status!=='closed' || a.trackType!==BASE ||
            a.rideType!==RIDE_TYPE || !Number.isInteger(x) || !Number.isInteger(y) ||
            x<2 || y<2 || x>=map.size.x-2 || y>=map.size.y-2 || args.allowed.indexOf(a.ride)<0) return {cost:0,placed:false};
        // Only ground and track from THIS batch may occupy the base footprint.
        for (var dy=-1;dy<=1;dy++) for (var dx=-1;dx<=1;dx++) {
            var es=map.getTile(x+dx,y+dy).elements;
            if (!es.some(function(e){return e.type==='surface' && e.hasOwnership;}) ||
                es.some(function(e){return e.isGhost || (e.type!=='surface' &&
                    (e.type!=='track' || args.allowed.indexOf(e.ride)<0));})) return {cost:0,placed:false};
        }
        var old=cheats.disableClearanceChecks, placed=false;
        try {
            cheats.disableClearanceChecks=true;
            a.flags=NO_SPEND;
            context.queryAction('trackplace',a,function(q){
                if (!q || q.error) return;
                context.executeAction('trackplace',a,function(r){placed=!!r && !r.error;});
            });
        } finally {cheats.disableClearanceChecks=old;}
        return {cost:0,placed:placed};
    }
    function placeBase(id,p,z,allowed,cb) {
        try {
            context.executeAction(OVERLAP_ACTION,{track:trackArgs(id,p,z,BASE),allowed:allowed.slice()},function(r){
                // Custom action result fields may not survive native serialization.
                // Verify the real origin track instead of trusting a custom field.
                var exists=map.getTile(p.x,p.y).elements.some(function(e){
                    return e.type==='track' && e.ride===id && e.trackType===BASE && !e.isGhost;
                });
                cb(r && !r.error && exists ? r : null);
            });
        } catch (_) {cb(null);}
    }
    // In a two-dimensional array, access buildings also intersect other new
    // bases and access buildings. Allow ONLY members of the current batch.
    function overlapAccess(args) {
        if (!canWork() || !args || !args.access || !Array.isArray(args.allowed)) return {cost:0};
        var a=args.access, x=a.x/TILE, y=a.y/TILE, ride=map.getRide(a.ride);
        if (!ride || ride.type!==RIDE_TYPE || ride.status!=='closed' || args.allowed.indexOf(a.ride)<0 ||
            !Number.isInteger(x) || !Number.isInteger(y) || x<1 || y<1 || x>=map.size.x-1 || y>=map.size.y-1 ||
            a.station!==0 || !Number.isInteger(a.direction) || a.direction<0 || a.direction>3 || typeof a.isExit!=='boolean') return {cost:0};
        var es=map.getTile(x,y).elements;
        if (!es.some(function(e){return e.type==='surface' && e.hasOwnership;}) ||
            es.some(function(e){return e.isGhost || (e.type!=='surface' &&
                ((e.type!=='track' && e.type!=='entrance') || args.allowed.indexOf(e.ride)<0));})) return {cost:0};
        var old=cheats.disableClearanceChecks;
        try {
            cheats.disableClearanceChecks=true;
            a.flags=NO_SPEND;
            context.queryAction('rideentranceexitplace',a,function(q){
                if(q && !q.error) context.executeAction('rideentranceexitplace',a,function(r){if(!r || r.error)buildIssue='Entrance/exit execute: '+actionError(r);});
                else buildIssue='Entrance/exit query: '+actionError(q);
            });
        } finally {cheats.disableClearanceChecks=old;}
        return {cost:0};
    }
    function placeAccess(id,p,isExit,allowed,cb) {
        var a={x:p.x*TILE,y:p.y*TILE,direction:p.direction,ride:id,station:0,isExit:isExit,flags:NO_SPEND};
        try {
            context.executeAction(ACCESS_ACTION,{access:a,allowed:allowed.slice()},function(r){
                var exists=map.getTile(p.x,p.y).elements.some(function(e){
                    return e.type==='entrance' && e.ride===id && !e.isGhost && e.object===(isExit?1:0);
                });
                cb(!!r && !r.error && exists);
            });
        } catch (_) {cb(false);}
    }
    // OpenRCT2's connectivity test checks the tile immediately outside each
    // entrance/exit. Direction is toward the tower, so subtract its delta.
    // Keep the outermost margin clear, rather than connect to the park network.
    function elementZ(e) {
        // Older API builds expose baseHeight, newer ones also expose baseZ.
        return Number.isInteger(e.baseZ) ? e.baseZ : Number.isInteger(e.baseHeight) ? e.baseHeight*8 : null;
    }
    function planAccessPaths(plan,ids,objects) {
        var unique=Object.create(null), out=[];
        for(var i=0;i<plan.rides.length;i++) {
            var p=plan.rides[i];
            for(var k=0;k<2;k++) {
                var a=k?p.exit:p.entrance;
                var e=map.getTile(a.x,a.y).elements.find(function(t){return t.type==='entrance' && t.ride===ids[i] && t.object===k && !t.isGhost;});
                if(!e){pathIssue='Missing '+(k?'exit':'entrance')+' for ride '+ids[i]+'.';return null;}
                var z=elementZ(e);
                if(z===null){pathIssue='Missing access height for ride '+ids[i]+'.';return null;}
                // The access location and facing were already validated by the
                // native entrance action. Do not reject older APIs that do not
                // expose the element's direction or expose a different encoding.
                var d=a.direction, x=a.x+(a.x-p.x)/2, y=a.y+(a.y-p.y)/2;
                if(x<=plan.x || y<=plan.y || x>=plan.x+plan.w-1 || y>=plan.y+plan.h-1 || !Number.isInteger(x)||!Number.isInteger(y)){
                    pathIssue='Access path outside the protected plot: '+x+', '+y+'.';return null;
                }
                var key=x+','+y+','+z, path=unique[key];
                if(!path){path={x:x,y:y,z:z,edges:0,object:objects.path,railingsObject:objects.rails};unique[key]=path;out.push(path);}
                path.edges|=1<<d;
            }
        }
        return out;
    }
    function isPath(e) {return e.type==='footpath' || e.type==='path';}
    function pathAt(p) {
        return map.getTile(p.x,p.y).elements.find(function(e){return isPath(e) && elementZ(e)===p.z && !e.isGhost;});
    }
    function pathIsHidden(p) {var e=pathAt(p);return !!e && e.isHidden;}
    function createdPathAt(p) {
        var found=map.getTile(p.x,p.y).elements.filter(function(e){return isPath(e) && !e.isGhost;});
        if(found.length!==1)return null;
        var z=elementZ(found[0]);
        if(z===null || !pathBuildLedger[p.x+','+p.y+','+z])return null;
        return Object.assign({},p,{z:z});
    }
    function actionError(result) {
        if(!result)return 'no response';
        var detail=result.errorMessage || result.errorTitle || result.error;
        return detail ? String(detail).slice(0,150) : 'no tile created';
    }
    function accessPath(args) {
        if(!busy || !canWork() || !args || !args.path)return {cost:0};
        var p=args.path;
        if(!Number.isInteger(p.x)||!Number.isInteger(p.y)||!Number.isInteger(p.z)||
            p.x<2||p.y<2||p.x>=map.size.x-2||p.y>=map.size.y-2){pathIssue='Invalid access path coordinates.';return {cost:0};}
        var e=pathAt(p), key=p.x+','+p.y+','+p.z;
        if(args.remove===true) {
            // Only remove a tile recorded as created during this placement.
            if(!pathBuildLedger[key])return {cost:0};
            delete pathBuildLedger[key];
            if(e){if(e.isHidden)e.isHidden=false;context.executeAction('footpathremove',{x:p.x*TILE,y:p.y*TILE,z:p.z,flags:NO_SPEND},function(){});}
            return {cost:0};
        }
        if(e || !Array.isArray(args.allowed) || !Number.isInteger(p.edges) || p.edges<1 || p.edges>15 ||
            !Number.isInteger(p.object)||!Number.isInteger(p.railingsObject)){pathIssue='Invalid or duplicate path at '+key+'.';return {cost:0};}
        var es=map.getTile(p.x,p.y).elements;
        if(!es.some(function(t){return t.type==='surface' && t.hasOwnership;}) || es.some(function(t){
            return t.isGhost || (t.type!=='surface' && ((t.type!=='track' && t.type!=='entrance') || args.allowed.indexOf(t.ride)<0));
        })){pathIssue='Path tile '+key+' contains a protected element.';return {cost:0};}
        // Native ordinary path placement works with standard loaded path objects.
        // This can join neighboring paths inside the array; the clear outer
        // tile of margin prevents any connection to pre-existing park paths.
        // Layout placement (explicit edges) is a fallback on incompatible builds.
        var old=cheats.disableClearanceChecks, errors=[];
        function attempt(name,a) {
            try {
                context.queryAction(name,a,function(q){
                    if(!q || q.error){errors.push(name+' query: '+actionError(q));return;}
                    context.executeAction(name,a,function(r){
                        if(!r || r.error)errors.push(name+' execute: '+actionError(r));
                    });
                });
            } catch(err){errors.push(name+': '+String(err).slice(0,100));}
            // Check the actual map, not just the result returned by the action.
            return pathAt(p);
        }
        try {
            cheats.disableClearanceChecks=true;
            var common={x:p.x*TILE,y:p.y*TILE,z:p.z,object:p.object,railingsObject:p.railingsObject,constructFlags:0,flags:NO_SPEND};
            e=attempt('footpathplace',Object.assign({},common,{direction:255,slope:0,slopeType:0,slopeDirection:0}));
            // If the ordinary action created an unexpected element, do NOT
            // try another action on it. Report its type/height for diagnosis.
            if(!e && !map.getTile(p.x,p.y).elements.some(isPath))
                e=attempt('footpathlayoutplace',Object.assign({},common,{edges:p.edges,slope:0}));
        } finally {cheats.disableClearanceChecks=old;}
        if(e){
            pathBuildLedger[key]=true;
            try {e.isHidden=true;} catch(err){pathIssue='Hide path at '+key+': '+String(err);return {cost:0};}
            if(!pathIsHidden(p))pathIssue='Could not hide path at '+key+'.';
        } else {
            // The target tile was path-free immediately before the native
            // action. If one path appeared at the wrong height, record its
            // actual height so failed-build cleanup can remove it.
            var unexpected=map.getTile(p.x,p.y).elements.filter(function(t){return isPath(t)&&!t.isGhost;});
            if(unexpected.length===1 && elementZ(unexpected[0])!==null){
                var actualZ=elementZ(unexpected[0]);pathBuildLedger[p.x+','+p.y+','+actualZ]=true;
                errors.push('Path created at height '+actualZ+', expected '+p.z);
            }
            pathIssue='Path '+key+': '+(errors.length?errors.join('; '):'No matching path after native action.');
        }
        return {cost:0};
    }
    function prepared(p, height, grass) {
        var s = eligibleSurface(p.x,p.y,false);
        return !!s && s.baseHeight === height && s.clearanceHeight === height && s.slope === 0 && s.surfaceStyle === grass && s.waterHeight === 0 && s.grassLength === 1;
    }
    // Native station loading gate. In OpenRCT2 bit 6 enables minimum wait;
    // Launched Freefall supports load options. No vehicle teleportation.
    var WAVE_DELAY = 8, HOLD_FLAG = 64, HOLD_TIME = 120;
    // A one-way, explicit park-wide cheat button. Use a custom action so
    // the setter runs in a mutable game context, not the window callback.
    function disableBreakdowns() {
        if(available()) {try {cheats.disableAllBreakdowns=true;} catch(_){}}
        return {cost:0};
    }
    function breakdownsDisabled() {
        try {return cheats.disableAllBreakdowns===true;} catch(_){return false;}
    }
    var READY_SETTLE = 64, SWEEP_TIMEOUT = 2400;
    var WAVE_KEY = 'freefallCascadeWaveV1', waves = [], loadedWaves = false;
    function holdRide(r) { r.minimumWaitingTime = HOLD_TIME; r.maximumWaitingTime = 0; r.departFlags = HOLD_FLAG; }
    function releaseRide(r) { r.departFlags = 0; r.minimumWaitingTime = 0; r.maximumWaitingTime = 0; }
    function waveRide(p) {
        var r = map.getRide(p.id);
        if (!r || r.type !== RIDE_TYPE || r.name !== p.name ||
            (r.status !== BUILD_STATUS_NAME && r.status !== 'testing')) return null;
        return r;
    }
    function waveCar(r,p) {
        if (!r.vehicles.length) return null;
        var c = map.getEntity(r.vehicles[0]);
        if (!c || c.type !== 'car' || c.ride !== p.id || c.isCrashed ||
            !Array.isArray(c.guests) || c.guests.some(function(g){return g !== null;})) return null;
        return c;
    }
    function recordGroup(p) { return Number.isInteger(p.group) ? p.group : p.column; }
    function newWave(records) {
        var groups=records.reduce(function(n,p){return Math.max(n,recordGroup(p)+1);},0);
        var nativeStart=records.length>0 && records.every(function(p){return p.nativeStart===true;});
        return {groups:groups,nativeStart:nativeStart,records:records.map(function(p){return {id:p.id,x:p.x,y:p.y,name:p.name,group:recordGroup(p),
            nativeStart:p.nativeStart===true,phase:nativeStart?'native':'hold',readyAt:null,releaseAt:0};}),
            start:null,nextGroup:0,waitingSince:null};
    }
    function saveWaves() {
        try { context.getParkStorage().set(WAVE_KEY,waves.map(function(w){return w.records.map(function(p){
            return {id:p.id,x:p.x,y:p.y,name:p.name,group:p.group,nativeStart:p.nativeStart};
        });})); } catch (_) { /* Session wave still works. */ }
    }
    function loadWaves() {
        if (loadedWaves) return;
        loadedWaves = true;
        try {
            var saved=context.getParkStorage().get(WAVE_KEY,null);
            // Prefer the most recent development release; never merge duplicate records. Never merge duplicate migrated records.
            var migrating=saved===null;
            if(migrating) {
                saved=context.getParkStorage('Rainbow Freefall Builder v20').get('rainbowWaveV20',null);
                if(saved===null) saved=context.getParkStorage('Rainbow Freefall Builder v19').get('rainbowWaveV19',null);
                if(saved===null) saved=context.getParkStorage('Rainbow Freefall Builder v18').get('rainbowWaveV18',null);
                if(saved===null) saved=context.getParkStorage('Rainbow Freefall Builder v17').get('rainbowWaveV17',null);
                if(saved===null) saved=context.getParkStorage('Rainbow Freefall Builder v16').get('rainbowWaveV16',null);
                if(saved===null) saved=context.getParkStorage('Rainbow Freefall Builder v15').get('rainbowWaveV15',null);
                if(saved===null) saved=context.getParkStorage('Rainbow Freefall Builder v14').get('rainbowWaveV14',null);
                if(saved===null) saved=context.getParkStorage('Rainbow Freefall Builder v13').get('rainbowWaveV13',null);
                if(saved===null) saved=context.getParkStorage('Rainbow Freefall Builder v12').get('rainbowWaveV12',null);
                if(saved===null) saved=context.getParkStorage('Rainbow Freefall Builder v11').get('rainbowWaveV11',null);
                if(saved===null) saved=context.getParkStorage('Rainbow Freefall Builder v10').get('rainbowWaveV10',null);
                if(saved===null) saved=context.getParkStorage('Rainbow Freefall Builder v8').get('rainbowWaveV8',[]);
            }
            if (Array.isArray(saved)) waves=saved.filter(Array.isArray).map(function(records){
                return newWave(records.filter(function(p){return p && Number.isInteger(p.id) && Number.isInteger(recordGroup(p)) &&
                    recordGroup(p)>=0 && recordGroup(p)<MAX_DIM*2-1 && typeof p.name==='string';}));
            }).filter(function(w){return w.groups>0;});
            if(migrating) saveWaves();
        } catch (_) { waves=[]; }
    }
    function registerWave(records) {
        loadWaves();
        var w=newWave(records); waves.push(w);
        if(!w.nativeStart) w.records.forEach(function(p){var r=waveRide(p); if(r) holdRide(r);});
        saveWaves();
    }
    // The tick hook runs on simulation ticks, not wall-clock time. Each sweep
    // has a readiness barrier; all healthy cars get a common new phase origin.
    // A late/broken car misses its slot instead of launching out of phase.
    function updateWave(w,now) {
        // Native-start arrays repeat using the game's own timing. No
        // per-tick statistics or waiting-time changes are needed for them.
        if(w.nativeStart) return;
        var ready=[], active=0;
        w.records.forEach(function(p){
            try {
                var r=waveRide(p);
                if(!r) {p.readyAt=null; p.inactive=true; return;}
                var c=waveCar(r,p);
                if (!c || (r.flags & ((1<<6)|(1<<7)|(1<<10)))) {p.readyAt=null; p.inactive=true; return;}
                p.inactive=false; active++;
                // Test runs do not wait for guests. They can sit in the
                // waiting-to-depart state with the minimum wait still active.
                // Count that as ready only for Test rides; preserve the proven
                // original open-ride station logic for new arrays.
                var atStation=c.status==='waiting_for_passengers' || c.status==='waiting_for_passengers_17' ||
                    (r.status==='testing' && c.status==='waiting_to_depart');
                var unloading=c.status==='unloading_passengers' || c.status==='unloading_passengers_1c';
                if (p.phase==='released') {
                    if(!atStation) p.phase='flight';
                    else if(now-p.releaseAt>SWEEP_TIMEOUT) {p.phase='hold';holdRide(r);}
                }
                if(p.phase==='flight' && (unloading || atStation)) {p.phase='hold';holdRide(r);}
                if(p.phase==='hold') {
                    // Do not apply the timer during departure/travel: native code
                    // also uses it to set the station countdown on departure.
                    if(atStation || unloading) {
                        if(r.departFlags!==HOLD_FLAG || r.minimumWaitingTime!==HOLD_TIME) holdRide(r);
                    }
                    if(atStation) {
                        if(p.readyAt===null) p.readyAt=now;
                        if(now-p.readyAt>=READY_SETTLE) ready.push({p:p,r:r});
                    } else p.readyAt=null;
                } else p.readyAt=null;
            } catch (_) {p.readyAt=null; p.inactive=true;}
        });
        if(!active) {w.start=null; w.waitingSince=null; return;}
        if(w.start===null) {
            if(w.waitingSince===null) w.waitingSince=now;
            if(ready.length===active || (ready.length && now-w.waitingSince>=SWEEP_TIMEOUT)) {
                w.start=now; w.nextGroup=0; w.waitingSince=null;
            } else return;
        }
        // Do not catch up by releasing multiple missed groups on one tick.
        var due=w.start+w.nextGroup*WAVE_DELAY;
        if(now<due) return;
        if(now!==due) w.start=now-w.nextGroup*WAVE_DELAY;
        var group=w.nextGroup;
        ready.forEach(function(q){if(q.p.group===group){
            releaseRide(q.r); q.p.phase='released'; q.p.releaseAt=now; q.p.readyAt=null;
        }});
        w.nextGroup++;
        if(w.nextGroup>=w.groups){w.start=null;w.waitingSince=now;}
    }
    function tickWaves() {
        if(!available() || context.paused || busy) return;
        loadWaves();
        var now=date.ticksElapsed;
        waves.forEach(function(w){try {updateWave(w,now);} catch (_) { /* Never interrupt gameplay. */ }});
    }

    function colorRide(id, p) {
        var r = map.getRide(id);
        holdRide(r); // Original Open-mode controller holds every car until its phase.
        r.name = 'Rainbow ' + p.name + ' Freefall ' + (id+1);
        var vc = r.vehicleColours;
        r.vehicleColours = (vc.length ? vc : [{}]).map(function(){return {body:p.color,trim:p.color,tertiary:p.color};});
        var tc = r.colourSchemes;
        r.colourSchemes = tc.map(function(){return {main:p.color,additional:p.color,supports:p.color};});
    }
    // Custom action provides a mutable game state on all supported API versions.
    // Hide track elements, not vehicles; never use ghost mode or change the ride type.
    function hideRow(args) {
        if (!available() || !args || !Array.isArray(args.rides)) return {cost:0};
        for (var i=0; i<args.rides.length; i++) {
            var p=args.rides[i];
            if (!p || !Number.isInteger(p.id) || !Number.isInteger(p.x) || !Number.isInteger(p.y) ||
                p.x<2 || p.y<2 || p.x>=map.size.x-2 || p.y>=map.size.y-2) continue;
            var r=map.getRide(p.id);
            if (!r || r.type!==RIDE_TYPE || r.status!==BUILD_STATUS_NAME || r.name!==p.name) continue;
            for (var dy=-2;dy<=2;dy++) for (var dx=-2;dx<=2;dx++) {
                var tile=map.getTile(p.x+dx,p.y+dy);
                var limit=tile.elements.length;
                // isHidden may rearrange tile elements on older builds. Reacquire after each setter.
                for (var k=0;k<limit;k++) {
                    var e=tile.elements.find(function(t){return (t.type==='track' || t.type==='entrance') && t.ride===p.id && !t.isGhost && !t.isHidden;});
                    if (!e) break;
                    e.isHidden=true;
                }
            }
        }
        return {cost:0};
    }
    function buildRow(plan,coords) {
        if(busy)return;
        var reasons=preflightReasons(plan,coords);
        if(!plan||!available()||!plan.config||!validSettings(plan.config)){
            placementError(reasons.length?reasons:['Bad settings']);return;
        }
        var gate = entranceHeight(), grass = grassIndex(), objects = objectsForRow();
        if(!gate)addReason(reasons,'No park gate');
        if(grass===null)addReason(reasons,'No plain grass');
        if(objects.ride===null)addReason(reasons,"No Freefall");
        if(objects.station===null)addReason(reasons,'No station');
        if(objects.path===null||objects.rails===null)addReason(reasons,'No path/rails');
        var z=gate?gate.height*8:0;
        if(gate && (z<16 || z%16!==0 || z+96+SECTIONS*32+64>2032))
            addReason(reasons,'Bad gate level');
        if(reasons.length){placementError(reasons);return;}
        busy = true; pathBuildLedger=Object.create(null); pathIssue=""; buildIssue="";
        var create = {rideType:RIDE_TYPE,rideObject:objects.ride,entranceObject:objects.station,colour1:0,colour2:0,inspectionInterval:2,flags:NO_SPEND};
        var newIds = [], newRides = [], newPaths = [], finished = false, aborting = false, stage="terrain", failedMessage="";
        // Native callbacks can execute synchronously. A small trampoline keeps
        // call-stack depth bounded even for 240 rides and thousands of actions.
        var queue = [], pumping = false;
        function advance(fn) {
            if (finished) return;
            queue.push(fn);
            if (pumping) return;
            pumping = true;
            try {
                while (queue.length && !finished) {
                    var next = queue.shift();
                    try { next(); } catch (err) { abort(String(err)); }
                }
            } finally { pumping = false; }
        }
        function done() {
            if (!finished) {
                finished = true; queue=[]; pathBuildLedger=Object.create(null); busy = false;
                if(aborting){
                    // After terrain work begins, failure may leave some land
                    // changed even though new rides and paths are rolled back.
                    placementError([failedMessage,'Land may differ']);
                }
            }
        }
        function abort(detail) {
            if (finished || aborting) return;
            failedMessage=(stage+': '+(detail||pathIssue||buildIssue||'Native action did not complete.')).slice(0,300);
            aborting=true; queue=[];
            // Roll back only IDs created in this placement. Terrain is not restored.
            function next() {
                if (!newIds.length) {done(); return;}
                var id = newIds.pop();
                native('ridedemolish',{ride:id,modifyType:0},function(){advance(next);});
            }
            function removePaths() {
                if (!newPaths.length) {advance(next);return;}
                var p=newPaths.pop();
                try { context.executeAction(PATH_ACTION,{path:p,remove:true},function(){advance(removePaths);}); }
                catch (_) {advance(removePaths);}
            }
            advance(removePaths);
        }
        function finishVisibility() {
            stage="Hide towers and access";
            try {
                context.executeAction(HIDE_ACTION,{rides:newRides},function(result) {
                    if (!result || result.error) {abort(); return;}
                    var hidden = newRides.every(function(p) {
                        var count=0;
                        for (var dy=-2;dy<=2;dy++) for (var dx=-2;dx<=2;dx++) {
                            var es=map.getTile(p.x+dx,p.y+dy).elements;
                            for (var j=0;j<es.length;j++) if((es[j].type==='track' || es[j].type==='entrance') && es[j].ride===p.id) {
                                count++; if (!es[j].isHidden) return false;
                            }
                        }
                        var ride=map.getRide(p.id);
                        return count>0 && ride && ride.status===BUILD_STATUS_NAME && ride.vehicles.length>0;
                    });
                    if (hidden && newPaths.every(pathIsHidden)) { registerWave(newRides); done(); } else abort("Visibility or open status verification failed.");
                });
            } catch (_) {abort();}
        }
        // As in v14, open all held rides before starting the readiness barrier.
        function startOne(i) {
            stage="Open rides ("+i+" of "+newRides.length+")";
            if (i === newRides.length) {finishVisibility(); return;}
            native('ridesetstatus',{ride:newRides[i].id,status:BUILD_STATUS},function(result) {
                if (!result) {abort();return;}
                advance(function(){startOne(i+1);});
            });
        }
        function buildPaths() {
            stage="Plan access paths";pathIssue="";
            // Read the real access elements after placement; share identical
            // path tiles between adjacent rides and combine their edge masks.
            var paths=planAccessPaths(plan,newIds,objects);
            if (!paths || !paths.length) {abort();return;}
            function one(i) {
                if(i===paths.length) {
                    if(!paths.every(pathIsHidden)){abort();return;}
                    advance(function(){startOne(0);});return;
                }
                var p=paths[i];
                stage="Place hidden path "+(i+1)+" of "+paths.length;pathIssue="";
                // Absent at preflight; if partially created, include in rollback.
                if(pathAt(p)){abort("Path already exists at "+p.x+", "+p.y);return;}
                try {
                    context.executeAction(PATH_ACTION,{path:p,allowed:newIds.slice()},function(result){
                        var made=createdPathAt(p);if(made)newPaths.push(made);
                        if(!result || result.error || !pathIsHidden(p)){abort();return;}
                        advance(function(){one(i+1);});
                    });
                } catch (err) {var made=createdPathAt(p);if(made)newPaths.push(made);abort(String(err));}
            }
            advance(function(){one(0);});
        }
        // Install all entrances and exits after all bases/tower extensions.
        // This avoids a later track placement running into an earlier entrance.
        function accessOne(i) {
            stage="Build access "+(i+1)+" of "+plan.rides.length;
            if (i === plan.rides.length) {advance(buildPaths); return;}
            var p=plan.rides[i], id=newIds[i];
            placeAccess(id,p.entrance,false,newIds,function(ok){
                if(!ok){abort();return;}
                placeAccess(id,p.exit,true,newIds,function(ok2){
                    if(!ok2){abort();return;}
                    try {colorRide(id,p); newRides.push({id:id,x:p.x,y:p.y,group:p.group,name:map.getRide(id).name});}
                    catch (_) {abort();return;}
                    advance(function(){accessOne(i+1);});
                });
            });
        }
        function buildOne(i) {
            stage="Build ride "+(i+1)+" of "+plan.rides.length;
            if (i === plan.rides.length) {advance(function(){accessOne(0);}); return;}
            var p = plan.rides[i];
            native('ridecreate',Object.assign({},create),function(r) {
                if (!r || !Number.isInteger(r.ride)) {abort(); return;}
                var id = r.ride; newIds.push(id);
                placeBase(id,p,z,newIds,function(base) {
                    if (!base) {abort(); return;}
                    function extension(j) {
                        if (j === SECTIONS) {advance(function(){buildOne(i+1);});return;}
                        native('trackplace',trackArgs(id,p,z+96+j*32,SECTION),function(result){
                            if(result) extension(j+1); else abort();
                        });
                    }
                    extension(0);
                });
            });
        }
        // Before clearing scenery, check ride creation is possible in this park.
        try {
            context.queryAction('ridecreate',create,function(q) {
                if (!q || q.error || !canWork()) {
                    var causes=[];
                    try {
                        if(park.research && typeof park.research.isObjectResearched==='function' &&
                            !park.research.isObjectResearched('ride',objects.ride))
                            causes.push('Not researched');
                    }catch(_){}
                    if(!canWork())causes.push('Build blocked');
                    else {causes.push('Ride rejected');causes.push(actionError(q));}
                    done();placementError(causes);return;
                }
                context.executeAction(ACTION,{tiles:plan.tiles,height:gate.height,gate:{x:gate.x,y:gate.y}},function(r) {
                    if (!r || r.error || !plan.tiles.every(function(p){return prepared(p,gate.height,grass);})) {
                        abort('Could not fully clear and flatten the plot.');return;
                    }
                    advance(function(){buildOne(0);});
                });
            });
        } catch (err) {if(!finished){done();placementError(['Build failed',String(err).slice(0,150)]);}}
    }
    function activateRow() {
        if (!available() || busy || !validSettings(settings)) return;
        if (ui.tool && ui.tool.id === ROW_ID) {rowPreview({mapCoords:lastRowCoords});return;}
        ui.activateTool({id:ROW_ID,cursor:'dig_down',filter:['terrain','water'],
            onMove:rowPreview,
            onDown:function(e){
                if(busy)return;
                try {buildRow(rowPreview(e),lastRowCoords);}
                catch (err) {busy=false;placementError(['Check failed',String(err).slice(0,150)]);}
            },
            onFinish:function(){lastRowCoords=null;ui.tileSelection.range=null;}});
    }

    // Construction settings only: changing these never recolors or retimes
    // existing arrays. The wave controller derives its phase groups per saved batch.
    var CONFIG_WINDOW = ID + '.configCascade1';
    // Start expanded for discoverability; remember the user's preference
    // for the current plugin session, independently of Reset defaults.
    var helpExpanded = true;
    function openConfig() {
        if (!available() || busy) return;
        var existing = ui.getWindow(CONFIG_WINDOW);
        if(existing) {existing.bringToFront();return;}
        // Disarm an old placement while editing the next configuration.
        if(ui.tool && ui.tool.id===ROW_ID) ui.tool.cancel();
        var draft=copySettings(settings), win;
        function refreshBreakdownButton() {
            if(!win) return;
            var button=win.findWidget('disableBreakdowns'),enabled=breakdownsDisabled();
            button.text=enabled?'Breakdowns disabled':'Disable breakdowns';
            button.isDisabled=enabled;
        }
        function refresh() {
            if(!win) return;
            win.findWidget('columns').text=String(draft.columns);
            win.findWidget('rows').text=String(draft.rows);
            win.findWidget('arrangement').selectedIndex=draft.arrangement;
            win.findWidget('square').isChecked=draft.square;
            refreshBreakdownButton();
            win.findWidget('wave').selectedIndex=draft.wave;
            win.findWidget('preset').selectedIndex=presetIndex(draft);
            win.findWidget('colourCount').text=String(draft.colourCount);
            win.findWidget('colourMinus').isDisabled=draft.colourCount<=1;
            win.findWidget('colourPlus').isDisabled=draft.colourCount>=6;
            for(var i=0;i<6;i++) {
                var picker=win.findWidget('colour'+i);
                picker.colour=draft.palette[i];
                picker.isDisabled=i>=draft.colourCount;
                picker.tooltip='Color '+(i+1)+': '+COLOR_NAMES[draft.palette[i]];
            }
        }
        function change(key,delta) {
            if(draft.square) {
                draft.columns=draft.rows=Math.max(1,Math.min(MAX_SQUARE,draft[key]+delta));
            } else {
                var other=key==='columns'?draft.rows:draft.columns;
                draft[key]=Math.max(1,Math.min(MAX_DIM,Math.floor(MAX_RIDES/other),draft[key]+delta));
            }
            refresh();
        }
        function changeColourCount(delta) {
            draft.colourCount=Math.max(1,Math.min(6,draft.colourCount+delta));
            refresh();
        }
        function toggleHelp() {
            if(!win)return;
            // Recreate a fixed-height window using native openWindow, instead
            // of depending on runtime window/visibility setters. Keep unsaved
            // draft values and the current screen position across the toggle.
            var position={x:win.x,y:win.y};
            helpExpanded=!helpExpanded;
            win.close();win=null;
            renderWindow(position);
        }
        function renderWindow(position) {
        var widgets=[
                {type:'label',x:10,y:20,width:58,height:13,text:'Columns:'},
                {type:'spinner',name:'columns',x:70,y:20,width:65,height:14,text:String(draft.columns),onIncrement:function(){change('columns',1);},onDecrement:function(){change('columns',-1);}},
                {type:'label',x:150,y:20,width:37,height:13,text:'Rows:'},
                {type:'spinner',name:'rows',x:190,y:20,width:65,height:14,text:String(draft.rows),onIncrement:function(){change('rows',1);},onDecrement:function(){change('rows',-1);}},
                {type:'checkbox',name:'square',x:270,y:20,width:180,height:14,text:'Lock square',isChecked:draft.square,onChange:function(checked){
                    draft.square=checked;
                    if(checked) draft.columns=draft.rows=Math.min(draft.columns,draft.rows,MAX_SQUARE);
                    refresh();
                }},
                {type:'label',x:10,y:40,width:105,height:13,text:'Color layout:'},
                {type:'dropdown',name:'arrangement',x:124,y:40,width:326,height:14,items:ARRANGEMENTS,selectedIndex:draft.arrangement,onChange:function(i){if(i>=0&&i<3){draft.arrangement=i;refresh();}}},
                {type:'label',x:10,y:60,width:105,height:13,text:'Wave pattern:'},
                {type:'dropdown',name:'wave',x:124,y:60,width:326,height:14,items:WAVE_PATTERNS,selectedIndex:draft.wave,onChange:function(i){if(i>=0&&i<WAVE_PATTERNS.length){draft.wave=i;refresh();}}},
                {type:'label',x:10,y:80,width:105,height:13,text:'Active colors:'},
                {type:'button',name:'colourMinus',x:124,y:80,width:24,height:14,text:'-',isDisabled:draft.colourCount<=1,onClick:function(){changeColourCount(-1);}},
                {type:'label',name:'colourCount',x:160,y:81,width:18,height:13,text:String(draft.colourCount)},
                {type:'button',name:'colourPlus',x:184,y:80,width:24,height:14,text:'+',isDisabled:draft.colourCount>=6,onClick:function(){changeColourCount(1);}},
                {type:'button',name:'disableBreakdowns',x:302,y:80,width:148,height:14,text:'Disable breakdowns',tooltip:'Enable the park-wide Disable all breakdowns cheat. To turn it off, use the game cheat menu.',onClick:function(){
                    if(!available()||busy)return;
                    try{context.executeAction(BREAKDOWN_ACTION,{},function(){refreshBreakdownButton();});}catch(_){}
                }},
                {type:'label',x:302,y:101,width:148,height:13,text:'Preset:'},
                {type:'dropdown',name:'preset',x:302,y:116,width:148,height:14,items:PALETTE_NAMES,selectedIndex:presetIndex(draft),onChange:function(i){
                    if(i>0 && i<=PRESETS.length) {
                        var p=paletteForPreset(i-1);draft.palette=p.palette;draft.colourCount=p.colourCount;
                    }
                    refresh();
                }},
                {type:'button',x:10,y:139,width:110,height:24,text:'Reset defaults',onClick:function(){draft=defaults();refresh();}},
                {type:'button',x:126,y:139,width:208,height:24,text:'Choose placement',onClick:function(){
                    if(!available()||busy||!validSettings(draft))return;
                    settings=copySettings(draft);win.close();activateRow();
                }},
                {type:'button',name:'toggleHelp',x:340,y:139,width:110,height:24,text:helpExpanded?'Collapse help':'Expand help',onClick:toggleHelp}
            ];
        // Presets and native colour pickers share the same control row.
        for(var i=0;i<6;i++) (function(slot){
            var x=10+slot*47;
            widgets.push({type:'label',x:x,y:101,width:46,height:13,text:'Color '+(slot+1)});
            widgets.push({type:'colourpicker',name:'colour'+slot,x:x+15,y:116,width:12,height:12,
                colour:draft.palette[slot],isDisabled:slot>=draft.colourCount,
                tooltip:'Color '+(slot+1)+': '+COLOR_NAMES[draft.palette[slot]],onChange:function(c){
                    if(slot<draft.colourCount && validColour(c)) draft.palette[slot]=c;
                    refresh();
                }});
        })(i);
        // The user's instructions and notes sit below all setup controls.
        var howTo=[
            {y:172,text:'Creates waves of colorful launched freefalls!'},
            {y:190,text:'1. Set the parameters to configure your pattern.'},
            {y:204,text:'2. Press "Choose placement" and find clear, owned land'},
            {y:217,x:23,text:'away from paths, rides, and park boundaries.'},
            {y:231,text:'3. Middle-click to rotate the pattern.'},
            {y:245,text:'4. Left-click to build. Press Escape to cancel.'},
            {y:262,text:'The game may briefly appear unresponsive during construction.'},
            {y:280,text:'NOTES:'},
            {y:294,text:'- Construction flattens land and removes scenery and water.'},
            {y:308,text:'- The plugin cannot remove arrays or restore the landscape.'},
            {y:322,text:'- Each array can contain up to 240 rides. Be mindful of'},
            {y:335,x:23,text:'park limits and performance.'},
            {y:349,text:'- Guests and mechanics cannot access the freefalls.'},
            {y:363,text:'- Disable breakdowns applies to the entire park.'},
            {y:377,text:'- Launched Freefall must be available in the scenario\'s'},
            {y:390,x:23,text:'research options.'},
            {y:404,text:'- Back up important parks before using the plugin.'}
        ];
        if(helpExpanded)howTo.forEach(function(line){var x=line.x||10;widgets.push({
            type:'label',x:x,y:line.y,width:450-x,height:13,text:line.text
        });});
        var desc={classification:CONFIG_WINDOW,title:'Freefall Cascade 1.0.10',width:460,height:helpExpanded?426:171,widgets:widgets};
        if(position && Number.isFinite(position.x) && Number.isFinite(position.y)){
            // Clamp the expanding window to the visible game viewport.
            desc.x=Math.max(0,Math.min(position.x,Math.max(0,ui.width-desc.width)));
            desc.y=Math.max(0,Math.min(position.y,Math.max(0,ui.height-desc.height)));
            if(!Number.isFinite(desc.x))desc.x=position.x;
            if(!Number.isFinite(desc.y))desc.y=position.y;
        }
        win=ui.openWindow(desc);
        refresh();
        }
        renderWindow();
    }

    function main() {
        if (typeof ui === 'undefined') return;
        context.registerAction(ACTION,
            function () { return { cost: 0 }; },
            function (event) {
                try { return apply(event.args); }
                catch (_) { return { cost: 0 }; }
            });
        context.registerAction(HIDE_ACTION,function(){return {cost:0};},function(e){
            try {return hideRow(e.args);} catch (_) {return {cost:0};}
        });
        context.registerAction(OVERLAP_ACTION,function(){return {cost:0};},function(e){
            try {return overlapBase(e.args);} catch (_) {return {cost:0};}
        });
        context.registerAction(ACCESS_ACTION,function(){return {cost:0};},function(e){
            try {return overlapAccess(e.args);} catch (_) {return {cost:0};}
        });
        // OpenRCT2 reserves ordinary left/right mouse buttons for native input.
        // Keep rotation bound to the supported middle-mouse shortcut.
        if (typeof ui.registerShortcut === 'function') ui.registerShortcut({
            id:ROW_ID+'.rotateMiddleV5',text:'Rainbow Freefall: Rotate plot clockwise',bindings:['MOUSE 3'],callback:rotateRow
        });
        context.registerAction(PATH_ACTION,function(){return {cost:0};},function(e){
            try {return accessPath(e.args);} catch (err) {pathIssue=String(err);return {cost:0};}
        });
        context.registerAction(BREAKDOWN_ACTION,function(){return {cost:0};},disableBreakdowns);
        context.subscribe('interval.tick',tickWaves);
        context.subscribe('map.change',function(){busy=false;pathBuildLedger=Object.create(null);waves=[];loadedWaves=false;});
        ui.registerMenuItem('Freefall Cascade 1.0.10', openConfig);
    }
    registerPlugin({ name: 'Freefall Cascade 1.0', version: '1.0.10',
        authors: ['Rainbow Freefall project'], type: 'local', licence: 'MIT',
        minApiVersion: 77, targetApiVersion: 77, main: main });
})();
