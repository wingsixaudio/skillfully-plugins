"""Canvas in a real browser, against a real hub: starting a canvas from what a device is, canvases written
as files, every kind of piece, a wide screen, a layout for a desk, a button of several steps, and arranging a
canvas by hand. Written with the platform's browser kit and run by its launcher (tools/browser.sh):

    .platform/testkit/browser/run.sh chromium plugins/canvas/canvas_browser_test.py "" \\
      --plugin=plugins/canvas --plugin=plugins/one-fader --with-store --with-lamp

What a canvas is and where its pieces go is in canvas_test.ts, and what a hub lets each person reach on one is
in canvas_hub_test.ts. This is the page itself.
"""
# needs: --with-store --with-lamp --plugin=../one-fader
import datetime, json, os, re
from kit import browser_test, OWNER_PIN, SET as ASK

SAM_PIN = "739264"


async def choose(frame, canvas_id):
    """Open the list of canvases and choose one, as a person would."""
    await frame.locator("#switchName").click()
    await frame.locator(f'#switchList [data-id="{canvas_id}"]').click()


async def story(t):
    owner, owner_ctx, base, shots, check, admin, state = t.owner, t.owner_ctx, t.base, t.shots, t.check, t.admin, t.state
    with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "fixtures_test.json")) as f:
        FIXTURES = json.load(f)

    # What the story needs to be there before it starts: a device nobody wrote a driver for, added from the
    # store; someone who is not a superuser, on a phone of their own; and the folder files are written into.
    lamp_id = await t.add_from_store("skillfully-test-lamp", "Stage lamp", {"host": "127.0.0.1", "port": int(t.lamp_port)}, holds="generic/reading/power")
    await t.give("one-fader", ["sim-console"])
    musician_id = await t.role("Musician", {"one-fader": ["watch", "adjust"]}, home="one-fader")
    pg, sam_id = await t.person("Sam", SAM_PIN, roles=[musician_id], slots={"ears": 1})
    everything = await (await owner_ctx.request.get(base + "/admin/api/all")).json()
    musician = next(r for r in everything["roles"] if r["id"] == musician_id)
    canvas_dir = os.path.join(await t.config_folder(), "screens", "canvas")
    os.makedirs(canvas_dir, exist_ok=True)

    # --- Starting from what the devices are ---
    given = await admin("/admin/api/screen/connections", {"id": "canvas", "drivers": ["sim-console", "sim-switch", lamp_id], "confirm": OWNER_PIN})
    check("Canvas can be given any kind of device", given.get("ok") is True, json.dumps(given))
    await owner.goto(base + "/s/canvas")
    cv = owner.frame_locator("#screen")
    await cv.locator("#shelf .item", has_text="Stage lamp").wait_for(timeout=10000)
    offered = await cv.locator("#shelf .item b").all_inner_texts()
    check("with no canvas yet, Canvas offers ones to start from, for the devices it was given", offered == ["Blank canvas", "My monitor mix", "Channel strips", "Input meters", "Power and lights", "Stage lamp"], str(offered))
    if shots: await owner.screenshot(path=f"{shots}/10-canvas-start.png")
    await cv.locator("#shelf .item", has_text="Stage lamp").get_by_role("button", name="Add").click()
    await cv.locator("#pages button").first.wait_for(timeout=8000)
    tabs = await cv.locator("#pages button").all_inner_texts()
    check("a device's ready-made buttons become a canvas, a page for each group", tabs == ["Levels", "Power"] and await cv.locator("#name").inner_text() == "Stage lamp", str(tabs))
    await cv.locator("#board button.piece", has_text="Full brightness").wait_for(timeout=8000)
    check("its buttons take their words from the device", await cv.locator("#board button.piece").all_inner_texts() == ["Full brightness", "Half brightness"], str(await cv.locator("#board button.piece").all_inner_texts()))
    await cv.locator("#pages button", has_text="Power").click()
    await cv.locator("#board button.piece", has_text="Lamp off").click()
    for _ in range(40):
        if (await state(lamp_id)).get("generic/reading/power") == "off": break
        await owner.wait_for_timeout(100)
    await cv.locator("#board button.piece", has_text="Lamp on").click()
    for _ in range(40):
        if (await state(lamp_id)).get("generic/reading/power") == "on": break
        await owner.wait_for_timeout(100)
    check("pressing one does what the device's author set it up to do", (await state(lamp_id)).get("generic/reading/power") == "on", json.dumps(await state(lamp_id))[:200])

    # --- Canvases written as files, the way an agent or someone at a keyboard would write them ---
    for name in ["switcher", "run-sheet"]:
        with open(os.path.join(canvas_dir, name + ".json"), "w") as dst: json.dump(FIXTURES[name], dst)
    with open(os.path.join(canvas_dir, "broken.json"), "w") as f:
        json.dump({"kind": "canvas", "name": "Half written", "pages": [{"name": "One", "pieces": [{"type": "slider", "at": [1, 1], "key": "level"}]}]}, f)
    with open(os.path.join(canvas_dir, "words.json"), "w") as f:
        json.dump({"kind": "canvas", "name": "<img src=x onerror=parent.postMessage({type:'set'},'*')>", "pages": [{"name": "<b>One</b>", "pieces": [{"type": "label", "at": [1, 1, 4, 1], "text": "<script>document.title='run'</script><img src=x>"}, {"type": "label", "at": [1, 2, 4, 1], "text": "second"}]}]}, f)
    await owner.goto(base + "/s/canvas")
    cv = owner.frame_locator("#screen")
    await cv.locator("#switchList [data-id]").nth(4).wait_for(state="attached", timeout=8000)
    names = await cv.locator("#switchList [data-id]").all_text_contents()
    check("canvases written as files are there beside the one made on the page", names == ["<img src=x onerror=parent.postMessage({type:'set'},'*')>", "Half written", "Run sheet", "Stage lamp", "Switcher"], str(names))
    await choose(cv, "words"); await cv.locator("#board .label").first.wait_for()
    check("every word of a canvas is shown as words and never run", await cv.locator("#board img, #board script, #switchList img").count() == 0 and "<script>" in await cv.locator("#board .label").first.inner_text() and await next(f for f in owner.frames if "/screens/canvas/" in f.url).title() == "Skillfully: canvas")
    await choose(cv, "broken"); await cv.locator("#blank li").first.wait_for()
    told = await cv.locator("#blank").inner_text()
    check("a canvas that cannot be drawn says which file and what is wrong with it", "Canvas has errors" in told and "broken.json" in told and "Page 1, piece 1 (slider)" in told and "needs a key such as" in told, told)
    # From here, note every value the hub sends this screen.
    canvas_frame = next(f for f in owner.frames if "/screens/canvas/" in f.url)
    await canvas_frame.evaluate("() => { window.heard = []; addEventListener('message', (e) => { if (e.data && e.data.type === 'state') window.heard.push(...Object.keys(e.data.values)); }); }")
    await choose(cv, "switcher"); await cv.locator("#board button.piece", has_text="Outlet 3").wait_for(timeout=8000)
    await owner.wait_for_timeout(300)
    heard = await canvas_frame.evaluate("() => window.heard")
    check("a canvas tells the hub which values it is showing, and is sent those and no others", 8 <= len(set(heard)) <= 16 and all(k.startswith(("switch/outlet/", "generic/")) for k in heard), f"{len(set(heard))} values: {sorted(set(heard))[:6]}")


    # --- A slider tied to an action that takes a number: done once, when it is let go ---
    with open(os.path.join(canvas_dir, "lamp-level.json"), "w") as f:
        json.dump({"kind": "canvas", "name": "Lamp level", "pages": [{"name": "One", "pieces": [
            {"type": "readout", "at": [1, 1, 4, 1], "key": "generic/reading/level", "device": lamp_id, "title": "Level now"},
            {"type": "slider", "at": [1, 2, 4, 1], "key": "generic/action/level", "device": lamp_id, "sends": "level", "min": 0, "max": 100, "shows": {"key": "generic/reading/level"}, "title": "Level"}]}]}, f)
    await owner.goto(base + "/s/canvas")
    cv = owner.frame_locator("#screen")
    await cv.locator("#switchList [data-id]", has_text="Lamp level").wait_for(state="attached", timeout=8000)
    await choose(cv, "lamp-level")
    knob = cv.locator("#board .slider")
    await knob.wait_for()
    now = cv.locator("#board .readout .num")
    await owner.wait_for_timeout(800)
    was = (await now.inner_text()).strip()
    check("a slider tied to an action rests where the device says the thing is", was not in ("", "—") and await knob.get_attribute("aria-valuenow") == was, f"{await knob.get_attribute('aria-valuenow')} {await now.inner_text()}")
    box = await knob.locator(".track").bounding_box()
    await owner.mouse.move(box["x"] + box["width"] * 0.1, box["y"] + box["height"] / 2)
    await owner.mouse.down()
    for part in (0.25, 0.5, 0.7, 0.8):
        await owner.mouse.move(box["x"] + box["width"] * part, box["y"] + box["height"] / 2)
        await owner.wait_for_timeout(120)
    await owner.wait_for_timeout(500)
    check("while it is being moved, nothing is sent: the device is where it was", (await now.inner_text()).strip() == was and (await knob.get_attribute("aria-valuenow")) not in ("30", None), f"{await now.inner_text()} {await knob.get_attribute('aria-valuenow')}")
    await owner.mouse.up()
    for _ in range(60):
        if (await now.inner_text()).strip() == "80": break
        await owner.wait_for_timeout(100)
    check("let go, the action is done once with the number it was let go at", (await now.inner_text()).strip() == "80" and await knob.get_attribute("aria-valuenow") == "80", f"{await now.inner_text()} {await knob.get_attribute('aria-valuenow')}")
    if shots: await owner.screenshot(path=f"{shots}/12-canvas-action-slider.png")

    # --- Every other kind of piece, on a canvas of two pages ---
    import datetime
    # Four minutes on, to the minute: between three and four are left now, and still over one when it is read.
    soon = (datetime.datetime.now() + datetime.timedelta(minutes=4)).strftime("%H:%M")
    with open(os.path.join(canvas_dir, "every-piece.json"), "w") as f:
        json.dump({"kind": "canvas", "name": "Every piece", "pages": [
            {"name": "Main", "pieces": [
                {"type": "light", "at": [1, 1, 2, 1], "key": "generic/reading/power", "device": lamp_id, "is": "on", "color": "red", "title": "Lamp is on"},
                {"type": "meter", "at": [3, 1, 2, 1], "key": "generic/reading/level", "device": lamp_id, "min": 0, "max": 100, "title": "Level"},
                {"type": "choice", "at": [1, 2, 4, 1], "key": "generic/action/level", "device": lamp_id, "sends": "level", "shows": {"key": "generic/reading/level"}, "title": "Preset",
                 "options": [{"value": 10, "title": "Low"}, {"value": 50, "title": "Half"}, {"value": 90, "title": "High"}]},
                {"type": "stepper", "at": [1, 3, 2, 1], "key": "generic/action/level", "device": lamp_id, "sends": "level", "shows": {"key": "generic/reading/level"}, "min": 0, "max": 100, "step": 10, "title": "Level"},
                {"type": "choice", "at": [3, 3, 2, 1], "key": "switch/outlet/4/on", "options": [{"value": True, "title": "On"}, {"value": False, "title": "Off"}], "title": "Outlet 4"},
                {"type": "countdown", "at": [1, 4, 4, 2], "until": soon, "title": "Starts"},
                {"type": "goto", "at": [1, 6, 2, 1], "page": "Lights", "color": "blue"},
                {"type": "meter", "at": [3, 6, 2, 1], "key": "console/input/2/meter", "title": "In 2"},
                {"type": "meter", "at": [1, 7, 1, 4], "key": "console/input/2/meter", "title": "Up"}]},
            {"name": "Lights", "pieces": [{"type": "goto", "at": [1, 1, 2, 1], "page": "Main", "title": "Back"}]}]}, f)
    await owner.goto(base + "/s/canvas")
    cv = owner.frame_locator("#screen")
    await cv.locator("#switchList [data-id]", has_text="Every piece").wait_for(state="attached", timeout=8000)
    await choose(cv, "every-piece")
    await cv.locator("#board .updown").wait_for()
    await owner.wait_for_timeout(600)
    check("every new kind of piece is drawn, and none says it cannot be used", await cv.locator("#board .piece").count() == 9 and await cv.locator("#board .piece.off").count() == 0, f"{await cv.locator('#board .piece').count()} drawn, {await cv.locator('#board .piece.off').count()} off")
    lamp_power = (await state(lamp_id)).get("generic/reading/power")
    check("a light is lit while its value is what lights it", ("lit" in (await cv.locator("#board .light").get_attribute("class"))) == (lamp_power == "on"), f"{lamp_power} {await cv.locator('#board .light').get_attribute('class')}")
    preset = cv.locator("#board .choice", has_text="Preset")
    await preset.get_by_role("radio", name="High").click()
    meter_num = cv.locator("#board .meter:not(.live) .num")
    for _ in range(50):
        if (await meter_num.inner_text()).strip() == "90": break
        await owner.wait_for_timeout(100)
    check("a choice tied to an action does it with the option pressed, and a meter shows what the device then reports", (await meter_num.inner_text()).strip() == "90" and await preset.get_by_role("radio", name="High").get_attribute("aria-checked") == "true" and await preset.get_by_role("radio", name="Half").get_attribute("aria-checked") == "false", f"{await meter_num.inner_text()}")
    await cv.locator("#board .updown").get_by_role("button", name="Less Level").click()
    for _ in range(50):
        if (await meter_num.inner_text()).strip() == "80": break
        await owner.wait_for_timeout(100)
    check("a stepper takes it down by a step, from what the device holds", (await meter_num.inner_text()).strip() == "80" and (await cv.locator("#board .updown .num").inner_text()).strip() == "80", await meter_num.inner_text())
    # One of the device's own meters. Its readings are not values: they come several times a second, and
    # the hub passes them on only because this canvas is showing one.
    live = cv.locator("#board .meter.live.across")
    cf = next(f for f in owner.frames if "/screens/canvas/" in f.url)
    # The bar is what its cover leaves showing: the cover is the part of the meter above the level.
    READ = """() => { const m = document.querySelector('#board .meter.live'); const t = getComputedStyle(m.querySelector('.cover')).transform;
      return { num: m.querySelector('.num').textContent, scale: t === 'none' ? null : Math.round((1 - Number(t.slice(7, -1).split(',')[0])) * 1e4) / 1e4, peak: !m.querySelector('.peak').hidden, now: m.getAttribute('aria-valuenow'),
        level: m.dataset.level || '', said: m.getAttribute('aria-valuetext'), high: m.querySelector('.fill').style.getPropertyValue('--high-at'), over: m.querySelector('.fill').style.getPropertyValue('--over-at'),
        ink: getComputedStyle(m.querySelector('.peak')).backgroundColor }; }"""
    # A page that is not the one in front is drawn seldom, and a meter is drawn, not stored.
    await owner.bring_to_front()
    await cf.evaluate(ASK, ["sim-console", "console/input/2/mute", False])
    await cf.evaluate(ASK, ["sim-console", "console/input/2/fader", 0])
    # Long enough for anything louder from before the fader moved to have been let go of.
    await owner.wait_for_timeout(2000)
    seen = []
    for _ in range(40):
        got = await cf.evaluate(READ)
        if got["num"].endswith(" dB") and float(got["num"][:-3]) > -30: seen.append(got)
        if len(seen) >= 6: break
        await owner.wait_for_timeout(150)
    loud = seen[-1] if seen else await cf.evaluate(READ)
    check("a meter tied to one of the device's own meters moves with it: a bar, a mark at the highest, and that highest as the number",
          await live.count() == 1 and len(seen) >= 6 and all(-23 <= float(g["num"][:-3]) <= -13 and 0.3 < g["scale"] < 0.99 and g["peak"] and g["now"] == g["num"][:-3] for g in seen)
          and len({g["scale"] for g in seen}) > 1 and await live.get_attribute("role") == "meter", str(seen[-3:] or loud))
    check("what a meter reads is never among the values the hub holds", "console/input/2/meter" not in await state("sim-console"))
    # Its length is painted in the colors of its range: where its kind says a reading is high, and too much.
    check("a meter is marked where its kind of device says a reading is high and where it is too much",
          60 < float(loud["high"][:-1]) < float(loud["over"][:-1]) < 100 and all(g["level"] == "" and g["said"] == g["num"] for g in seen), str(loud))
    plain = loud["ink"]
    await cf.evaluate(ASK, ["sim-console", "console/input/2/fader", 10])
    for _ in range(40):
        got = await cf.evaluate(READ)
        if got["level"] == "high": break
        await owner.wait_for_timeout(150)
    check("past that mark, the highest of the last moment says so: in its color, and in words for whoever cannot see color",
          got["level"] == "high" and got["said"] == got["num"] + ", high" and got["ink"] != plain, str(got))
    await cf.evaluate(ASK, ["sim-console", "console/input/2/fader", 0])
    for _ in range(40):
        got = await cf.evaluate(READ)
        if got["level"] == "" and got["num"].endswith(" dB") and float(got["num"][:-3]) < -13: break
        await owner.wait_for_timeout(150)
    check("and back under it, it no longer does", got["level"] == "" and got["ink"] == plain, str(got))
    # The same meter standing up. However narrow it is, its number is whole in it and its bar stays in the middle.
    STANDING = """() => { const m = document.querySelector('#board .meter.live.up'), n = m.querySelector('.num'), a = m.getBoundingClientRect(), t = m.querySelector('.track').getBoundingClientRect();
      return { num: n.textContent, cut: n.scrollWidth > n.clientWidth, off: Math.abs((t.left + t.width / 2) - (a.left + a.width / 2)), wide: a.width }; }"""
    async def standing():
        got = []
        for _ in range(12):
            got.append(await cf.evaluate(STANDING)); await owner.wait_for_timeout(150)
        return got
    roomy = await standing()
    check("a standing meter with room gives its number to a tenth, with no unit, and never cut short",
          all(re.fullmatch(r"-\d+\.\d", g["num"]) and not g["cut"] and g["off"] < 0.6 for g in roomy), str(roomy[-2:]))
    await cf.evaluate("() => { document.querySelector('#board .meter.live.up').style.width = '32px'; }")
    await owner.wait_for_timeout(400)
    narrow = await standing()
    check("one too narrow for that gives whole numbers instead: nothing is cut off, and the bar stays in the middle of it",
          all(re.fullmatch(r"-\d+", g["num"]) and not g["cut"] and g["off"] < 0.6 and g["wide"] < 33 for g in narrow), str(narrow[-2:]))
    await cf.evaluate("() => { document.querySelector('#board .meter.live.up').style.width = ''; }")
    await cf.evaluate(ASK, ["sim-console", "console/input/2/mute", True])
    for _ in range(50):
        got = await cf.evaluate(READ)
        if got["num"] == "-90 dB" and got["scale"] == 0: break
        await owner.wait_for_timeout(100)
    check("when the sound stops the bar falls away and the number follows it down", got["num"] == "-90 dB" and got["scale"] == 0, str(got))
    await cf.evaluate(ASK, ["sim-console", "console/input/2/mute", False])
    outlet = cv.locator("#board .choice", has_text="Outlet 4")
    was_on = (await state("sim-switch"))["switch/outlet/4/on"]
    await outlet.get_by_role("radio", name="Off" if was_on else "On").click()
    for _ in range(50):
        if (await state("sim-switch"))["switch/outlet/4/on"] != was_on: break
        await owner.wait_for_timeout(100)
    check("a choice tied to a value sets it, and the one the device now holds is lit", (await state("sim-switch"))["switch/outlet/4/on"] == (not was_on) and await outlet.get_by_role("radio", name="Off" if was_on else "On").get_attribute("aria-checked") == "true")
    left = (await cv.locator("#board .countdown .num").inner_text()).strip()
    check("a countdown counts down to its time, marked as close in the last five minutes", left[0] in "1234" and ":" in left and "soon" in await cv.locator("#board .countdown").get_attribute("class"), left)
    if shots: await owner.screenshot(path=f"{shots}/14-canvas-every-piece.png")
    await cv.locator("#board button.goto", has_text="Lights").click()
    await cv.locator("#board button.goto", has_text="Back").wait_for(timeout=5000)
    await cv.locator("#board button.goto", has_text="Back").click()
    await cv.locator("#board .updown").wait_for(timeout=5000)
    check("a page button goes to its page, and one there comes back", True)
    await choose(cv, "lamp-level")
    knob = cv.locator("#board .slider"); now = cv.locator("#board .readout .num")
    await knob.wait_for()

    # --- On a wide screen a canvas uses the room there is ---
    narrow = (await cv.locator("#board").bounding_box())["width"]
    await owner.set_viewport_size({"width": 1440, "height": 900})
    await owner.wait_for_timeout(400)
    wide = (await cv.locator("#board").bounding_box())["width"]
    check("on a computer's screen a canvas fills the width, not a strip down the middle", wide > 1380 and narrow < 420, f"{narrow} then {wide}")
    if shots: await owner.screenshot(path=f"{shots}/13-canvas-wide.png")
    box = await knob.locator(".track").bounding_box()
    await owner.mouse.move(box["x"] + box["width"] * 0.8, box["y"] + box["height"] / 2)
    await owner.mouse.down()
    await owner.mouse.move(box["x"] + box["width"] * 0.5, box["y"] + box["height"] / 2)
    await owner.wait_for_timeout(150)
    await owner.mouse.up()
    for _ in range(60):
        if (await now.inner_text()).strip() == "50": break
        await owner.wait_for_timeout(100)
    check("and drawn larger, a slider still lands where the pointer let it go", (await now.inner_text()).strip() == "50", await now.inner_text())
    # Let go of, a slider does not keep the keyboard: a key pressed afterward for something else moves nothing.
    held = await knob.evaluate("(e) => document.activeElement === e")
    await owner.keyboard.press("End"); await owner.keyboard.press("ArrowUp"); await owner.wait_for_timeout(400)
    check("a slider moved by hand lets go of the keyboard when the hand lets go", not held and (await now.inner_text()).strip() == "50", f"{held} {await now.inner_text()}")
    await knob.focus(); await owner.keyboard.press("ArrowUp")
    for _ in range(40):
        if (await now.inner_text()).strip() != "50": break
        await owner.wait_for_timeout(100)
    check("someone who goes to a slider with the keyboard still moves it with the keys", (await now.inner_text()).strip() != "50" and await knob.evaluate("(e) => document.activeElement === e"), await now.inner_text())
    await owner.keyboard.press("ArrowDown")
    for _ in range(40):
        if (await now.inner_text()).strip() == "50": break
        await owner.wait_for_timeout(100)
    await knob.evaluate("(e) => e.blur()")
    await choose(cv, "every-piece"); await cv.locator("#board .updown").wait_for()
    await owner.wait_for_timeout(300)
    fits = await next(f for f in owner.frames if "/screens/canvas/" in f.url).evaluate("() => { const b = document.querySelector('#board').getBoundingClientRect(); return [Math.round(b.width), Math.round(b.bottom), innerHeight]; }")
    check("a taller canvas is drawn as large as fits on the screen, with nothing to scroll", fits[0] > 700 and fits[1] <= fits[2], str(fits))
    if shots: await owner.screenshot(path=f"{shots}/13b-canvas-wide-every-piece.png")


    # --- A desktop layout of its own: a fine grid that is the whole screen ---
    await cv.locator("#layouts button", has_text="Desktop").click()
    await cv.locator("#blank", has_text="No desktop layout").wait_for()
    check("a canvas drawn only for a phone offers, on Desktop, to create a desktop layout", await cv.get_by_role("button", name="Create desktop layout").is_visible())
    await cv.get_by_role("button", name="Create desktop layout").click(); await cv.locator("#done").wait_for()
    cells = await cv.locator("#board .cell").count()
    check("arranging the new desktop layout shows the whole fine grid, 48 by 27", cells == 48 * 27, str(cells))
    await cv.locator("#addPiece").select_option("button"); await cv.locator("#pickFind").fill("outlet 1 on")
    await cv.locator("#pickList .pick").first.click(); await owner.wait_for_timeout(300)
    spans = await next(f for f in owner.frames if "/screens/canvas/" in f.url).evaluate("() => { const s = document.querySelector('#board .slot'); return [s.style.gridColumn, s.style.gridRow]; }")
    check("a button added to a desktop layout takes about a phone button's room: 4 by 2 fine cells", spans == ["1 / span 4", "1 / span 2"], str(spans))
    await cv.locator("#layouts button", has_text="Mobile").click(); await owner.wait_for_timeout(300)
    check("while arranging, Mobile switches to the canvas as drawn for a phone, untouched", await cv.locator("#board .cell").count() < 48 * 27 and await cv.locator("#board.fixed").count() == 0)
    await cv.locator("#layouts button", has_text="Desktop").click(); await owner.wait_for_timeout(300)
    await cv.locator("#done").click(); await cv.locator("#arrange").wait_for()
    await cv.locator("#board.fixed .piece").first.wait_for()
    drawn = await next(f for f in owner.frames if "/screens/canvas/" in f.url).evaluate("() => { const b = document.querySelector('#board').getBoundingClientRect(); return [Math.round(b.right), Math.round(b.bottom), innerWidth, innerHeight]; }")
    check("kept, the desktop layout is what a wide screen shows, drawn whole within the screen", await cv.locator("#layouts button[aria-pressed=true]").inner_text() == "Desktop" and drawn[0] <= drawn[2] and drawn[1] <= drawn[3], str(drawn))
    await cv.locator("#layouts button", has_text="Mobile").click()
    await cv.locator("#board .updown").first.wait_for()
    check("Mobile shows the phone layout on the same screen", await cv.locator("#board.fixed").count() == 0)
    await cv.locator("#layouts button", has_text="Desktop").click(); await cv.locator("#board.fixed").wait_for()
    await owner.set_viewport_size({"width": 390, "height": 844})
    await owner.goto(base + "/s/canvas")
    cv = owner.frame_locator("#screen")
    await cv.locator("#switchList [data-id]").nth(4).wait_for(state="attached", timeout=8000)
    await choose(cv, "switcher"); await cv.locator("#board button.piece", has_text="Outlet 3").wait_for(timeout=8000)
    canvas_frame = next(f for f in owner.frames if "/screens/canvas/" in f.url)
    lamp_on = cv.locator("#board button.piece", has_text="Lamp on")
    check("a button is lit by a reading of its device", "lit" in await lamp_on.get_attribute("class") and "lit" not in await cv.locator("#board button.piece", has_text="Lamp off").get_attribute("class"), await lamp_on.get_attribute("class"))
    three = cv.locator("#board button.piece", has_text="Outlet 3")
    was = "lit" in await three.get_attribute("class")
    await three.click()
    await cv.locator("#board button.piece.lit", has_text="Outlet 3").wait_for(timeout=5000)
    check("a repeated row of buttons: the one pressed turns the outlet on and lights up", not was and (await state("sim-switch"))["switch/outlet/3/on"] is True)
    if shots: await owner.screenshot(path=f"{shots}/10b-canvas-switcher.png")

    # --- One button, several steps in turn ---
    with open(os.path.join(canvas_dir, "scene.json"), "w") as f:
        json.dump({"kind": "canvas", "name": "Scene", "pages": [{"name": "One", "pieces": [
            {"type": "button", "at": [1, 1, 4, 1], "title": "Walk-in", "steps": [
                {"key": "switch/outlet/1/on", "value": True},
                {"key": "switch/outlet/2/brightness", "value": 42},
                {"wait": 1.5},
                {"key": "switch/outlet/1/on", "value": False}]},
            {"type": "button", "at": [1, 2, 4, 1], "title": "Broken scene", "steps": [
                {"key": "switch/outlet/4/on", "value": True},
                {"key": "switch/outlet/9/on", "value": True}]}]}]}, f)
    await owner.goto(base + "/s/canvas"); cv = owner.frame_locator("#screen")
    await cv.locator("#switchList [data-id]", has_text="Scene").wait_for(state="attached", timeout=8000)
    await choose(cv, "scene")
    walk = cv.locator("#board button.piece", has_text="Walk-in")
    await walk.click()
    await cv.locator("#board button.piece.busy", has_text="Walk-in").wait_for(timeout=3000)
    # The first steps are done while it waits, before the last one.
    midway = {}
    for _ in range(30):
        midway = await state("sim-switch")
        if midway["switch/outlet/1/on"] is True or not await cv.locator("#board button.piece.busy").count(): break
        await owner.wait_for_timeout(50)
    await cv.locator("#board button.piece.busy").wait_for(state="detached", timeout=8000)
    after = await state("sim-switch")
    check("a button with steps does them in turn, waiting where it says, and shows it is busy meanwhile", midway["switch/outlet/1/on"] is True and round(after["switch/outlet/2/brightness"]) == 42 and after["switch/outlet/1/on"] is False, f"{midway.get('switch/outlet/1/on')} {after.get('switch/outlet/2/brightness')} {after.get('switch/outlet/1/on')}")
    await cv.locator("#board button.piece", has_text="Broken scene").click()
    await cv.locator("#said", has_text="Stopped at step 2 of 2").wait_for(timeout=8000)
    check("it stops at the first step that fails and says which", (await state("sim-switch"))["switch/outlet/4/on"] is True)
    await choose(cv, "switcher"); await cv.locator("#board button.piece", has_text="Outlet 3").wait_for(timeout=8000)
    await choose(cv, "run-sheet"); await cv.locator("#board .clock .num").wait_for()
    check("one canvas holds pieces of several devices, and a clock", re.match(r"^\d{1,2}:\d\d:\d\d", await cv.locator("#board .clock .num").inner_text()) is not None and await cv.locator("#board .readout .num").inner_text() == "on" and await cv.locator("#board button.piece[aria-pressed]").count() == 2, await cv.locator("#board").inner_text())
    house = cv.locator("#board .slider", has_text="House lights")
    box = await house.locator(".track").bounding_box()
    await owner.mouse.move(box["x"] + box["width"] * .9, box["y"] + 4); await owner.mouse.down()
    await owner.mouse.move(box["x"] + box["width"] * .3, box["y"] + 4, steps=6); await owner.mouse.up()
    for _ in range(40):
        if abs((await state("sim-switch"))["switch/outlet/2/brightness"] - 30) <= 3: break
        await owner.wait_for_timeout(100)
    dim = (await state("sim-switch"))["switch/outlet/2/brightness"]
    check("a slider lying down sets the brightness it is dragged to", abs(dim - 30) <= 3 and await house.locator(".num").inner_text() == f"{round(dim)}%", f"{dim} {await house.locator('.num').inner_text()}")
    if shots: await owner.screenshot(path=f"{shots}/10c-canvas-run-sheet.png")
    # The owner adds the ear-mix canvas. Nobody has set the owner's own ears, and it says so.
    await cv.locator("#switchName").click(); await cv.locator("#newCanvas").click()
    await cv.locator("#shelf .item", has_text="My monitor mix").get_by_role("button", name="Add").click()
    await cv.locator("#board .slider").first.wait_for(timeout=8000)
    check("a piece that needs something nobody has set for you says so, and sends nothing", await cv.locator("#board .slider.off").count() == 8 and "Not assigned" in await cv.locator("#board .slider").first.inner_text(), await cv.locator("#board .slider").first.inner_text())

    # A canvas of nothing but words is for everyone, so the test's one is taken away again before Sam looks.
    os.remove(os.path.join(canvas_dir, "words.json"))
    # Sam is given the two abilities about Sam's own ears, on Canvas. The same canvas is now Sam's own mix.
    musician = next(r for r in everything["roles"] if r["name"] == "Musician")
    saved = await admin("/admin/api/role", {"role": {**musician, "grants": {**musician["grants"], "canvas": ["see-my-ears", "adjust-my-ears"]}}})
    check("a role can be given part of Canvas", saved.get("ok") is True, json.dumps(saved)[:200])
    # Sam was turned off earlier. The owner turns Sam back on, and Sam signs in again.
    await admin("/admin/api/person/disabled", {"id": sam_id, "disabled": False})
    # Sam is signed in already, on a phone of their own. Opening the hub lands them on their home screen.
    await pg.goto(base + "/")
    await pg.wait_for_url("**/s/one-fader")
    await pg.goto(base + "/s/canvas")
    sv = pg.frame_locator("#screen")
    await sv.locator("#board .slider").first.wait_for(timeout=10000)
    check("Sam is shown the one canvas with anything of Sam's on it, and no way to add, arrange or remove one", await sv.locator("#name").inner_text() == "My monitor mix" and not await sv.locator("#switcher").is_visible() and not await sv.locator("#arrange").is_visible(), await sv.locator("header").inner_text())
    strips = await sv.locator("#board .slider .name").all_inner_texts()
    check("each strip takes its name from the board", len(strips) == 8 and strips[1] == (await state("sim-console"))["console/input/2/name"], str(strips))
    two = sv.locator("#board .slider").nth(1)
    box = await two.locator(".track").bounding_box()
    await pg.mouse.move(box["x"] + 4, box["y"] + box["height"] * .5); await pg.mouse.down()
    await pg.mouse.move(box["x"] + 4, box["y"] + box["height"] * .2, steps=8); await pg.mouse.up()
    # The board ends up where the thumb was let go, and the strip shows what the board holds.
    words = lambda v: ("+" if v > 0 else "") + f"{v:.1f}"
    # Waited for as an outcome: the board and the strip agree, and still agree a moment later. Agreeing once
    # is not enough, since the last step of a drag can still be on its way when the one before it lands.
    level, told, settled = None, "", 0
    for _ in range(80):
        now, said = (await state("sim-console"))["console/input/2/bus/1/level"], await two.locator(".num").inner_text()
        settled = settled + 1 if (now, said) == (level, told) and now > -90 and said == words(now) else 0
        level, told = now, said
        if settled >= 3: break
        await pg.wait_for_timeout(100)
    check("dragging a strip moves that input in Sam's own bus on the board", settled >= 3 and -20 < level < 5, f"{level} {told}")
    if shots: await pg.screenshot(path=f"{shots}/10d-canvas-sam.png")
    sf = next(f for f in pg.frames if "/screens/canvas/" in f.url)
    ack = await sf.evaluate(ASK, ["sim-console", "console/input/2/bus/5/level", 0])
    check("whatever a canvas has on it, Sam's reach stops at Sam's own bus", ack.get("ok") is False and ack.get("error", {}).get("code") == "not_allowed", json.dumps(ack))
    ack = await sf.evaluate(ASK, ["sim-switch", "switch/outlet/1/on", True])
    check("and Sam cannot flip a switch through Canvas", ack.get("ok") is False and (await state("sim-switch"))["switch/outlet/1/on"] is False, json.dumps(ack))
    kept = await sf.evaluate("""() => new Promise((res) => {
      addEventListener("message", (e) => { if (e.data.type === "doc-ack" && e.data.ref === "probe-doc") res(e.data); });
      parent.postMessage({ type: "doc-put", id: "my-ears", doc: { kind: "canvas", name: "Sam's", pages: [] }, ref: "probe-doc" }, "*");
      setTimeout(() => res({ timeout: true }), 1500);
    })""")
    check("or change a canvas", kept.get("ok") is False, json.dumps(kept))
    probes = await t.ways_out(sf)
    check("Canvas is held to the same sandbox as every screen", all(v == "blocked" for k, v in probes.items() if k != "origin") and probes["origin"] == "null", json.dumps(probes))
    await pg.goto(base + "/s/one-fader")

    # --- Arranging a canvas on the screen: choose, drag, size, add, and nothing is kept until Done ---
    def on_disk(name):
        with open(os.path.join(canvas_dir, name + ".json")) as f: return json.load(f)
    async def cells(locator):
        return await locator.evaluate("(e) => [e.style.gridColumn, e.style.gridRow].join(' | ')")
    await choose(cv, "run-sheet"); await cv.locator("#board .clock .num").wait_for()
    before = on_disk("run-sheet")
    await cv.locator("#arrange").click(); await cv.locator("#board .cell").first.wait_for()
    check("arranging shows the grid, and a bar with what can be done", await cv.locator("#bar #done").is_visible() and await cv.locator("#bar #undo").is_disabled() and not await cv.locator("#pick").is_visible())
    outlet = (await state("sim-switch"))["switch/outlet/1/on"]
    one = cv.locator("#board .slot", has=cv.locator("button[aria-pressed]")).first
    await one.click(); await cv.locator("#panel h2", has_text="Toggle").wait_for()
    await owner.wait_for_timeout(300)
    check("while arranging, touching a piece chooses it and does not use it", (await state("sim-switch"))["switch/outlet/1/on"] is outlet and await cv.locator("#setKey").input_value() == "switch/outlet/1/on")
    back = cv.locator("#board .slot", has_text="Band back")
    await back.click(); await cv.locator("#panel h2", has_text="Button").wait_for(); await owner.wait_for_timeout(700)
    was = await cells(back)
    box = await back.bounding_box()
    await owner.mouse.move(box["x"] + 30, box["y"] + 30); await owner.mouse.down()
    await owner.mouse.move(box["x"] + 30, box["y"] + 30 + 68 * 2, steps=6); await owner.mouse.up()
    await owner.wait_for_timeout(300)
    check("dragging the chosen piece moves it by whole cells", [was, await cells(back)] == ["3 / span 2 | 6 / span 1", "3 / span 2 | 8 / span 1"], f"{was} -> {await cells(back)}")
    await cv.locator("#undo").click()
    check("Undo puts it back", await cells(back) == was and await cv.locator("#undo").is_disabled(), await cells(back))
    await back.click(); await owner.wait_for_timeout(700)
    grip = await cv.locator("#board .slot.sel .grip").bounding_box(); wide = (await back.bounding_box())["width"]
    await owner.mouse.move(grip["x"] + 10, grip["y"] + 10); await owner.mouse.down()
    await owner.mouse.move(grip["x"] + 10 - wide / 2, grip["y"] + 10 + 68, steps=6); await owner.mouse.up()
    await owner.wait_for_timeout(300)
    check("dragging its corner sizes it", await cells(back) == "3 / span 1 | 6 / span 2", await cells(back))
    await back.focus(); await owner.keyboard.press("ArrowLeft"); await owner.wait_for_timeout(200)
    check("and the arrow keys move it too", await cells(cv.locator("#board .slot", has_text="Band back")) == "2 / span 1 | 6 / span 2", await cells(cv.locator("#board .slot", has_text="Band back")))
    check("two pieces left on the same cell are marked, so it is seen before it is kept", await cv.locator("#board .slot.clash").count() == 2, str(await cv.locator("#board .slot.clash").count()))
    # A new piece is tied to something by choosing from what the devices have.
    await cv.locator("#addPiece").select_option("slider"); await cv.locator("#pickFind").wait_for()
    await cv.locator("#pickFind").fill("input 3 bus 2 level")
    found = await cv.locator("#pickList .pick").all_inner_texts()
    check("adding a piece asks what to tie it to, from what the screen's devices have", len(found) == 1 and "Send level, input 3, bus 2" in found[0] and "console/input/3/bus/2/level" in found[0], str(found[:3]))
    await cv.locator("#pickFind").fill("input meter 3")
    check("a device's meters are not offered to a slider", await cv.locator("#pickList .pick", has_text="Input meter").count() == 0)
    await cv.locator("#picker button", has_text="Close").click()
    await cv.locator("#addPiece").select_option("meter"); await cv.locator("#pickFind").wait_for()
    await cv.locator("#pickFind").fill("input meter 3")
    found = await cv.locator("#pickList .pick").all_inner_texts()
    check("they are offered to a meter, by name, from what the device says it has", len(found) == 1 and "Input meter, input 3" in found[0] and "console/input/3/meter" in found[0], str(found[:3]))
    await cv.locator("#picker button", has_text="Close").click()
    await cv.locator("#addPiece").select_option("slider"); await cv.locator("#pickFind").wait_for()
    await cv.locator("#pickFind").fill("input 3 bus 2 level")
    await cv.locator("#pickList .pick").first.click(); await cv.locator("#panel h2", has_text="Slider").wait_for()
    check("the new piece is on the canvas, chosen, in the first place it fits", await cv.locator("#setKey").input_value() == "console/input/3/bus/2/level" and await cv.locator("#board .slot.sel .slider").count() == 1)
    check("nothing has reached the hub yet", on_disk("run-sheet") == before)
    if shots: await owner.screenshot(path=f"{shots}/11-canvas-arranging.png")
    await cv.locator("#done").click(); await cv.locator("#arrange").wait_for()
    after = on_disk("run-sheet")["pages"][0]["pieces"]
    check("Done keeps the canvas, as the same kind of file anyone could have written", [p["at"] for p in after if p.get("title") == "Band back"] == [[2, 6, 1, 2]] and any(p.get("key") == "console/input/3/bus/2/level" and p["type"] == "slider" for p in after) and len(after) == len(before["pages"][0]["pieces"]) + 1, json.dumps(after)[-400:])
    made = next((p for p in after if p.get("key") == "console/input/3/bus/2/level"), {})
    check("a slider put on a canvas is a whole strip: it takes the name, the label and the meter of the input it belongs to", [made.get(k) for k in ("title", "tint", "icon", "meter")] == [{"key": f"console/input/3/{k}"} for k in ("name", "color", "icon", "meter")], str(made))
    strip = cv.locator("#board .slider.metered", has_text="Input 3")
    await strip.wait_for(timeout=8000)
    check("and the canvas is in use again, with the new piece on it", not await cv.locator("#bar").is_visible() and await cv.locator("#board .cell").count() == 0)
    # The strip: its name on the color of the input's label, over both the slider and the meter beside it.
    await owner.wait_for_timeout(600)
    laid = await strip.evaluate("""e => { const r = (q) => e.querySelector(q).getBoundingClientRect(); const n = r('.name'), t = r('.lanes > .track'), m = r('.meter.beside');
      return [getComputedStyle(e.querySelector('.name')).backgroundColor, n.left <= t.left, n.right >= m.right, n.bottom <= t.top, m.left > t.right, e.querySelector('.meter.beside').classList.contains('live')]; }""")
    check("its name is on the color of the input's label, across the top, over the slider and over a meter that stands beside it", laid == ["rgb(138, 143, 152)", True, True, True, True, True], str(laid))
    check("a label with no picture on it shows none", await strip.locator(".pic").is_hidden())
    put = """(e, pairs) => { for (const [k, v] of pairs) parent.postMessage({ type: "set", plugin: "sim-console", key: "console/input/3/" + k, value: v, ref: "strip-" + k + v }, "*"); }"""
    await strip.evaluate(put, [["color", "2"], ["icon", "1"]]); await owner.wait_for_timeout(900)
    look = await strip.evaluate("""e => { const n = e.querySelector('.name'), p = e.querySelector('.pic');
      const probe = document.createElement('i'); probe.style.color = 'var(--on-accent)'; e.append(probe); const dark = getComputedStyle(probe).color; probe.remove();
      return [getComputedStyle(n).backgroundColor, getComputedStyle(n).color === dark, p.hidden, (getComputedStyle(p).webkitMaskImage || getComputedStyle(p).maskImage).slice(0, 31), p.title]; }""")
    check("when the label changes on the device the strip follows: its new color, ink that reads on it, and the picture its driver ships", look == ["rgb(229, 72, 77)", True, False, 'url("data:image/svg+xml;base64,', "Microphone"], str(look))
    if shots: await owner.screenshot(path=f"{shots}/11b-canvas-strip.png")
    await strip.evaluate(put, [["color", "1"], ["icon", "0"]]); await owner.wait_for_timeout(600)
    check("and goes back when the label does", await strip.locator(".pic").is_hidden() and await strip.locator(".name").evaluate("e => getComputedStyle(e).backgroundColor") == "rgb(138, 143, 152)")
    # Cancel loses what was done, after asking once.
    await cv.locator("#arrange").click(); await cv.locator("#board .cell").first.wait_for()
    await cv.locator("#board .slot", has_text="Band back").click(); await cv.locator("#removePiece").click()
    await cv.locator("#cancel").click()
    check("Cancel asks before losing changes", await cv.locator("#cancel").inner_text() == "Discard changes?" and await cv.locator("#bar").is_visible())
    await cv.locator("#cancel").click(); await cv.locator("#arrange").wait_for()
    check("and then nothing is kept", on_disk("run-sheet")["pages"][0]["pieces"] == after and await cv.locator("#board button.piece", has_text="Band back").count() == 1)
    # A canvas from nothing: named, a group that repeats, and a second page.
    await cv.locator("#switchName").click(); await cv.locator("#newCanvas").click(); await cv.locator("#startEmpty").click(); await cv.locator("#setName").wait_for()
    await cv.locator("#setName").fill("Video desk"); await cv.locator("#setName").blur()
    await cv.locator("#addPiece").select_option("button"); await cv.locator("#pickFind").fill("outlet 1 on")
    await cv.locator("#pickList .pick").first.click(); await cv.locator("#groupPiece").click()
    await cv.locator("#panel .field", has_text="Repeats").locator("select").select_option("range")
    await cv.locator("#setTo").fill("4"); await cv.locator("#setTo").blur()
    await cv.locator("#board .slot[data-path^='1/1']").nth(1).click(); await cv.locator("#panel h2", has_text="Button").wait_for()
    await cv.locator("#panel .parts select").first.select_option("{n}")
    await cv.locator("#panel .field", has_text="Name").get_by_role("button", name="Use value").click()
    await cv.locator("#pickFind").fill("outlet name 1"); await cv.locator("#pickList .pick").first.click()
    await cv.locator("#panel .parts select").nth(1).select_option("{n}") if await cv.locator("#panel .parts select").count() > 1 else None
    await cv.locator("#addPage").click(); await cv.locator("#setPage").fill("Lamp"); await cv.locator("#setPage").blur()
    await cv.locator("#addPiece").select_option("clock")
    # A countdown is added by hand too, and says what it counts down to where it can be changed.
    await cv.locator("#addPiece").select_option("countdown")
    await cv.locator("#setUntil").fill("18:45"); await cv.locator("#setUntil").press("Tab")
    if shots: await owner.screenshot(path=f"{shots}/11b-canvas-new.png")
    await cv.locator("#done").click(); await cv.locator("#arrange").wait_for()
    made = on_disk("video-desk")
    added = made["pages"][1]["pieces"]
    check("a countdown added by hand counts down to the time typed for it", any(x["type"] == "countdown" and x["until"] == "18:45" for x in added), json.dumps(added))
    row = made["pages"][0]["pieces"][0]
    check("a new canvas is kept under a file name made from its name", made["name"] == "Video desk" and [p["name"] for p in made["pages"]] == ["Page 1", "Lamp"] and made["pages"][1]["pieces"][0]["type"] == "clock", json.dumps(made)[:300])
    check("a piece put in a group and repeated is written once, with the item's name in its key", row["type"] == "group" and row["repeat"] == {"as": "n", "from": 1, "to": 4} and row["pieces"][0]["key"] == "switch/outlet/{n}/on", json.dumps(row))
    await cv.locator("#board button.piece").nth(3).wait_for(timeout=8000)
    check("and it is drawn four times, opened as soon as it is kept", await cv.locator("#board button.piece").count() == 4 and await cv.locator("#switchList [aria-current]").get_attribute("data-id") == "video-desk", str(await cv.locator("#board button.piece").all_inner_texts()))

    # Deleting a canvas is in Edit, under Settings, and asks twice.
    await cv.locator("#arrange").click(); await cv.locator("#canvasSheet").click()
    await cv.locator("#deleteCanvas").click()
    check("Delete canvas asks to be confirmed", await cv.locator("#deleteCanvas").inner_text() == "Confirm delete" and await cv.locator("#switchList [data-id='video-desk']").count() == 1)
    await cv.locator("#deleteCanvas").click(); await cv.locator("#arrange").wait_for()
    await cv.locator("#switchList [data-id='video-desk']").wait_for(state="detached", timeout=8000)
    check("confirmed, the canvas is gone, and another one is shown", await cv.locator("#switchList [aria-current]").get_attribute("data-id") != "video-desk")



browser_test(story)
