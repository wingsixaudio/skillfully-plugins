"""Team in a real browser, against a real hub: parts, people, a profile as a save slot under a person, and a
lineup put on the board. Written with the platform's browser kit and run by its launcher:

    .platform/testkit/browser/run.sh chromium plugins/team/team_browser_test.py "" --plugin=plugins/team

What Team works out from a profile is in team_test.ts, and what a hub lets each person do with it is in
team_hub_test.ts. This is the page itself, as a person at a desk and then at a phone meets it.
"""
import json, re
from kit import browser_test, OWNER_PIN


async def story(t):
    owner, base, shots, check, admin, state = t.owner, t.base, t.shots, t.check, t.admin, t.state
    # --- Team: parts, people, a profile as a save slot under a person, and a lineup put on the board ---
    await admin("/admin/api/screen/connections", {"id": "team", "drivers": ["sim-console"], "confirm": OWNER_PIN})
    # It is used at a desk first, so that is where it is tried first.
    phone_size = owner.viewport_size
    await owner.set_viewport_size({"width": 1500, "height": 950})
    await owner.goto(base + "/s/team"); await owner.wait_for_timeout(1200)
    tf = next((f for f in owner.frames if "/screens/team/" in f.url), None)
    check("the Team screen opens", tf is not None)
    if tf:
        IN3, IN7, IN5 = "console/input/3/", "console/input/7/", "console/input/5/"
        async def board_has(want):
            for _ in range(60):
                held = await state("sim-console")
                if all(held.get(k) == v for k, v in want.items()): return True
                await owner.wait_for_timeout(100)
            return False
        async def named(field, text):
            await tf.locator(field).fill(text); await tf.locator(field).press("Tab")
            await tf.locator("#tree .node button", has_text=text).first.wait_for()
        tree = lambda: tf.locator("#tree .node").evaluate_all("els => els.map(e => [e.dataset.type, e.querySelector('button').textContent, e.style.paddingLeft])")
        # Input 3 and input 5 are each given a sound, as someone at the board would.
        sound = {IN3 + "mute": True, IN3 + "fader": -5, IN3 + "own/eq/low-gain": "4.2", IN3 + "own/eq/model": "VINTAGE", IN3 + "preamp/gain": 12.5, IN3 + "preamp/phantom": True, IN5 + "own/eq/low-gain": "-2", IN5 + "own/dynamics/on": "1"}
        await tf.evaluate("(values) => parent.postMessage({ type: 'set-many', plugin: 'sim-console', values, ref: 90001 }, '*')", sound)
        check("two inputs have a sound to keep", await board_has(sound))
        # The tree: Guitars with Electric inside it, Vocals, and two people.
        await tf.locator("#addPart").click(); await named("#partName", "Guitars")
        await tf.locator("#partAdd").click(); await named("#partName", "Electric")
        await tf.locator("#addPart").click(); await named("#partName", "Vocals")
        await tf.locator("#byPerson").click()
        await tf.locator("#addPerson").click(); await named("#personName", "Sam")
        await tf.locator("#addPerson").click(); await named("#personName", "Alex")
        await tf.locator("#byPart").click()
        check("parts are a tree, one inside another", await tree() == [["part", "Guitars", "0px"], ["part", "Electric", "16px"], ["part", "Vocals", "0px"]], str(await tree()))
        cols = [await tf.locator(s).bounding_box() for s in ("#treeCard", "#middle", "#lineupCard")]
        check("at a desk the team is on the left, what is selected in the middle and the lineup on the right", cols[0]["x"] + cols[0]["width"] <= cols[1]["x"] and cols[1]["x"] + cols[1]["width"] <= cols[2]["x"] and cols[2]["x"] + cols[2]["width"] <= 1500, str(cols))
        # A profile is a save slot under a person, tagged with a part. Sam's guitar is read from input 3.
        await tf.locator("#tree .node button", has_text="Electric").click()
        await tf.locator("#partProfile").click()
        await tf.locator("#makePerson").select_option(label="Sam")
        check("a profile made from a part is already tagged with it", await tf.locator("#makePart").evaluate("s => s.selectedOptions[0].textContent.trim()") == "Electric")
        await tf.locator("#makeName").fill("White Schecter")
        check("nothing is read until something is picked", await tf.locator("#makeRead").is_disabled() and "Choose what to read" in await tf.locator("#makeGroups").inner_text())
        await tf.locator("#makeInputs button[data-n='3']").click()
        await tf.locator("#makeGroups label", has_text="eq").wait_for()
        check("inputs are picked by number, each with its name, and the button says what will be read", await tf.locator("#makeInputs button").count() == 48 and "Input 3" in await tf.locator("#makeInputs button[data-n='3']").inner_text() and await tf.locator("#makeEars button").count() == 16 and await tf.locator("#makeRead").inner_text() == "Read input 3")
        groups = [t.strip() for t in await tf.locator("#makeGroups label").all_inner_texts()]
        checked = await tf.locator("#makeGroups input:checked").evaluate_all("els => els.map(e => e.value)")
        check("the groups offered are the ones the board has for that input, its own under its own names", groups == ["Mute and fader (2)", "Sends (64)", "Gain and phantom power (2)", "dynamics (2)", "eq (3)", "strip (1)"], str(groups))
        check("how a channel sounds is kept unless unchecked; its level and its preamp only when asked for", checked == ["own/dynamics", "own/eq", "own/strip"], str(checked))
        await tf.locator("#makeGroups label", has_text="Mute and fader").locator("input").check()
        await tf.locator("#makeGroups label", has_text="Gain and phantom power").locator("input").check()
        await tf.locator("#makeRead").click()
        await tf.locator("#oneName", has_text="White Schecter").wait_for()
        read = await tf.locator("#oneRead").inner_text()
        check("reading keeps the settings of the checked groups, and changes nothing on the board", "from input 3" in read and "10 settings" in read and await board_has(sound), read)
        g1, g2 = await tf.locator("#groups details").nth(0).bounding_box(), await tf.locator("#groups details").nth(1).bounding_box()
        check("its settings are laid out in columns, every group open", g1["y"] == g2["y"] and g2["x"] > g1["x"] and await tf.locator("#groups details[open]").count() == 5, f"{g1} {g2}")
        # A second guitar for Sam, and a vocal read from input 5, each made from the person.
        for name, part, source in (("Black G&L", "Electric", "3"), ("Lead vocal", "Vocals", "5")):
            await tf.locator("#byPerson").click()
            await tf.locator("#tree .node.person button", has_text="Sam").click()
            await tf.locator("#personProfile").click()
            await tf.locator("#makePart").select_option(label=part) if part == "Vocals" else await tf.locator("#makePart").select_option(index=2)
            await tf.locator("#makeName").fill(name); await tf.locator(f"#makeInputs button[data-n='{source}']").click()
            await tf.locator("#makeGroups label", has_text="eq").wait_for()
            await tf.locator("#makeRead").click()
            await tf.locator("#oneName", has_text=name).wait_for()
        check("by person, each person has all of their profiles, each saying its part and which is usual", await tf.locator("#tree .node").evaluate_all("els => els.map(e => [e.dataset.type, e.querySelector('button').textContent, e.querySelector('.tag')?.textContent || ''])") == [["person", "Alex", ""], ["person", "Sam", ""], ["profile", "Black G&L", "Electric · usual"], ["profile", "Lead vocal", "Vocals · usual"], ["profile", "White Schecter", "Electric"]])
        await tf.locator("#byPart").click()
        check("by part, a person is under every part they have a profile for, and nobody else is", [r[:2] for r in await tree()] == [["part", "Guitars"], ["part", "Electric"], ["person", "Sam"], ["profile", "Black G&L"], ["profile", "White Schecter"], ["part", "Vocals"], ["person", "Sam"], ["profile", "Lead vocal"]], str(await tree()))
        # The usual profile is the one a person is queued with.
        await tf.locator("#tree .node.profile button", has_text="White Schecter").click()
        await tf.locator("#usual").check()
        await tf.locator("#tree .node.profile", has_text="White Schecter").locator(".tag", has_text="usual").wait_for()
        # Who is on: Sam under Electric queues the usual guitar, and Sam under Vocals the vocal.
        await tf.locator("#tree .node.person").nth(0).locator("input").check()
        await tf.locator("#queue .item").first.wait_for()
        await tf.locator("#tree .node.person").nth(1).locator("input").check()
        await tf.locator("#queue .item").nth(1).wait_for()
        lineup = lambda: tf.locator("#queue .item").evaluate_all("els => els.map(e => [e.querySelector('b').textContent, e.querySelector('.dim').textContent, e.querySelector('select').value])")
        check("checking a person under a part queues their usual profile for it, headed for the input it was read from", await lineup() == [["White Schecter", "Sam · Electric", "3"], ["Lead vocal", "Sam · Vocals", "5"]], str(await lineup()))
        # Swapping: another of Sam's guitars takes the place of the first, and nothing else moves.
        await tf.locator("#tree .node.profile", has_text="Black G&L").locator("input").check()
        await tf.locator("#queue .item b", has_text="Black G&L").wait_for()
        check("one person has one profile on for a part: checking another takes its place", await lineup() == [["Black G&L", "Sam · Electric", "3"], ["Lead vocal", "Sam · Vocals", "5"]] and not await tf.locator("#tree .node.profile", has_text="White Schecter").locator("input").is_checked(), str(await lineup()))
        await tf.locator("#tree .node.profile", has_text="White Schecter").locator("input").check()
        await tf.locator("#queue .item b", has_text="White Schecter").wait_for()
        # Headed for other inputs this time: the guitar on 7, and the vocal on 7 too, which is pointed out.
        await tf.locator("#queue .item", has_text="White Schecter").locator("select").select_option("7")
        await tf.locator("#queue .item", has_text="Lead vocal").locator("select").select_option("7")
        await tf.locator("#clashes .note").wait_for()
        check("two profiles headed for one input are pointed out", "input 7" in await tf.locator("#clashes").inner_text())
        await tf.locator("#queue .item", has_text="Lead vocal").locator("select").select_option("8")
        await tf.locator("#clashes .note").wait_for(state="detached")
        # Everyone who is on, asked about first and then put on the board together.
        await tf.locator("#previewAll").click()
        await tf.locator("#allSummary").wait_for()
        said = await tf.locator("#allSummary").inner_text()
        rows = [t.strip() for t in await tf.locator("#queue .item .result").all_inner_texts()]
        check("Preview all says what would change for everyone who is on, profile by profile, and sends nothing", said == "8 settings would change for 2 profiles." and rows == ["6 settings would change, 2 need care.", "2 settings would change."] and (await state("sim-console")).get(IN7 + "mute") is False, said + " " + str(rows))
        check("and that some of it needs care", "2 settings need care" in await tf.locator("#allCareful").inner_text())
        if shots: await owner.screenshot(path=f"{shots}/30-team-lineup.png", full_page=True)
        await tf.locator("#applyAll").click()
        await tf.locator("#allApplied").wait_for()
        on_board = {IN7 + "mute": True, IN7 + "fader": -5, IN7 + "own/eq/low-gain": "4.2", IN7 + "own/eq/model": "VINTAGE", IN7 + "preamp/gain": 12.5, IN7 + "preamp/phantom": True, "console/input/8/own/eq/low-gain": "-2", "console/input/8/own/dynamics/on": "1"}
        check("Apply puts every queued profile on the input it is headed for", (await tf.locator("#allApplied").inner_text()).startswith("Set 8 settings for 2 profiles") and await board_has(on_board))
        await tf.locator("#undoAll").click()
        await tf.locator("#allUndone").wait_for()
        was = {IN7 + "mute": False, IN7 + "fader": -90, IN7 + "own/eq/low-gain": "0", IN7 + "own/eq/model": "STD", IN7 + "preamp/gain": 0, IN7 + "preamp/phantom": False, "console/input/8/own/eq/low-gain": "0", "console/input/8/own/dynamics/on": "0"}
        check("Undo all puts every one of those settings back", "Put back 8 settings" in await tf.locator("#allUndone").inner_text() and await board_has(was))
        # On a board that is read-only, Preview all still answers and nothing can be applied.
        await admin("/admin/api/driver/mode", {"id": "sim-console", "mode": "listen", "confirm": OWNER_PIN})
        await tf.locator("#previewAll").click()
        await tf.locator("#allHeld").wait_for()
        check("on a read-only board the lineup can still be previewed, and Apply is not on offer", "Read-only" in await tf.locator("#allHeld").inner_text() and await tf.locator("#applyAll").is_disabled())
        await admin("/admin/api/driver/mode", {"id": "sim-console", "mode": "act", "confirm": OWNER_PIN})
        # One profile by itself: a setting left out, a preview, apply and undo.
        await tf.locator("#tree .node.profile button", has_text="White Schecter").click()
        await tf.locator("#groups details", has_text="eq").locator(".settings label", has_text="model").click()
        await tf.locator("#oneRead", has_text="1 not put back").wait_for()
        check("a profile that is on is headed for where the lineup says", await tf.locator("#places select").evaluate_all("els => els.map(e => e.value)") == ["7"])
        await tf.locator("#preview").click()
        await tf.locator("#previewSummary").wait_for()
        said = await tf.locator("#previewSummary").inner_text(); changes = await tf.locator("#previewChanges").inner_text(); careful = await tf.locator("#previewCareful").inner_text()
        check("one profile's preview shows each setting as it is and would be, and what needs care with why", said.startswith("5 settings would change on input 7 (Input 7)") and "4 already match" in said and "0 → 4.2" in changes and "Off → On" in changes and "VINTAGE" not in changes and "48 volts" in careful, said)
        await tf.locator("#apply").click(); await tf.locator("#applied").wait_for()
        check("Apply sends what the preview showed, and the setting left out stays as it was", await board_has({IN7 + "mute": True, IN7 + "own/eq/low-gain": "4.2", IN7 + "own/eq/model": "STD"}))
        await tf.locator("#undo").click(); await tf.locator("#undone").wait_for()
        check("Undo puts back what those settings were", await board_has({IN7 + "mute": False, IN7 + "own/eq/low-gain": "0"}))
        # Read again after the sound changed at the board: the difference, kept as a new version.
        await tf.evaluate("(values) => parent.postMessage({ type: 'set-many', plugin: 'sim-console', values, ref: 90002 }, '*')", {IN3 + "own/eq/low-gain": "1"})
        await board_has({IN3 + "own/eq/low-gain": "1"})
        await tf.locator("#places select[data-in='1']").select_option("3")
        await tf.locator("#again").click(); await tf.locator("#againSummary").wait_for()
        differs = await tf.locator("#againOut").inner_text()
        check("reading again shows what differs from what was saved", "1 setting differs on input 3 (Input 3)" in differs and "4.2 → 1" in differs, differs)
        await tf.locator("#againLabel").fill("Brighter"); await tf.locator("#againSave").click()
        await tf.locator("#older .row").first.wait_for()
        check("saved as a new version, the one before is kept and can be gone back to", "Use this one" in await tf.locator("#older").inner_text() and "1 not put back" in await tf.locator("#oneRead").inner_text())
        if shots: await owner.screenshot(path=f"{shots}/31-team-profile.png", full_page=True)
        # What a profile holds can be changed by hand: a value is pressed and typed over.
        LOW = "in/1/own/eq/low-gain"
        to = await tf.locator("#places select[data-in='1']").input_value()
        check("each setting says where it lives on the board", await tf.locator(f"#groups label[for='set-{LOW}']").get_attribute("title") == f"console/input/{to}/own/eq/low-gain")
        check("with nothing changed by hand, nothing is waiting to be kept", await tf.locator("#editsBar").is_hidden())
        await tf.locator(f"#groups button.value[data-name='{LOW}']").click()
        await tf.locator("#groups input.value").fill("4"); await tf.locator("#groups input.value").press("Enter")
        await tf.locator("#editsBar").wait_for()
        cell = tf.locator(f"#groups button.value[data-name='{LOW}']")
        check("a value typed over is shown as changed, with what was saved a hover away", await cell.inner_text() == "4" and "edited" in await cell.get_attribute("class") and await cell.get_attribute("title") == "Changed here. Saved as 1." and (await tf.locator("#editsSaid").inner_text()).startswith("1 value changed here and not kept yet."))
        muted = await tf.locator("#groups button.value[data-name='in/1/mute']").inner_text()
        await tf.locator("#groups button.value[data-name='in/1/mute']").click()
        await tf.locator("#editsSaid", has_text="2 values changed").wait_for()
        check("a switch turns over when pressed", [muted, await tf.locator("#groups button.value[data-name='in/1/mute']").inner_text()] in (["On", "Off"], ["Off", "On"]))
        await tf.locator("#groups button.value[data-name='in/1/fader']").click()
        await tf.locator("#groups input.value").fill("loud"); await tf.locator("#groups input.value").press("Enter")
        check("what is typed for a number has to be a number, or nothing changes", await tf.locator("#groups button.value[data-name='in/1/fader']").inner_text() == "-5" and (await tf.locator("#editsSaid").inner_text()).startswith("2 values changed"))
        await tf.locator("#groups button.value[data-name='in/1/fader']").click()
        await tf.locator("#groups input.value").fill("-2"); await tf.locator("#groups input.value").press("Escape")
        check("Escape leaves a value as it was", await tf.locator("#groups button.value[data-name='in/1/fader']").inner_text() == "-5")
        await tf.locator("#editsDrop").click()
        await tf.locator("#editsBar").wait_for(state="hidden")
        check("Discard puts every value back to what was saved", await tf.locator(f"#groups button.value[data-name='{LOW}']").inner_text() == "1" and await tf.locator("#groups button.value[data-name='in/1/mute']").inner_text() == muted)
        await tf.locator(f"#groups button.value[data-name='{LOW}']").click()
        await tf.locator("#groups input.value").fill("4"); await tf.locator("#groups input.value").press("Enter")
        await tf.locator("#editsLabel").fill("By hand"); await tf.locator("#editsSave").click()
        await tf.locator("#oneRead", has_text="By hand").wait_for()
        check("a version made by hand says so, and where it had been read from", (await tf.locator("#oneRead").inner_text()).startswith("Changed by hand ") and ", after being read from input 3, By hand." in await tf.locator("#oneRead").inner_text(), await tf.locator("#oneRead").inner_text())
        cell = tf.locator(f"#groups button.value[data-name='{LOW}']")
        check("kept, it is a new version with the one before still there", await cell.inner_text() == "4" and "edited" not in await cell.get_attribute("class") and await tf.locator("#older .row").count() == 2 and await tf.locator("#editsBar").is_hidden())
        # Settings are copied from one place to another of its kind: here one guitar's EQ onto the other.
        await tf.locator("#groups details[data-group='in/1/own/eq'] summary button", has_text="Copy").click()
        await tf.locator("#clipNote").wait_for()
        note = " ".join((await tf.locator("#clipSaid").inner_text()).split())
        check("a group is copied, and the screen says what is held and where it can go", note.startswith("Copied eq of Input 3 Input 3, from White Schecter: 3 settings. Paste puts them on an input of this profile or any other."), note)
        check("copying a group does not open or close it", await tf.locator("#groups details[data-group='in/1/own/eq'][open]").count() == 1)
        await tf.locator("#closeAll").click()
        shut = await tf.locator("#groups details[open]").count()
        await tf.locator("#openAll").click()
        check("every group is closed or opened at once", shut == 0 and await tf.locator("#groups details[open]").count() == await tf.locator("#groups details").count())
        await tf.locator("#tree .node.profile button", has_text="Black G&L").click()
        await tf.locator("#oneName", has_text="Black G&L").wait_for()
        await tf.locator("#groups .placeRow .paste").click()
        await tf.locator("#editsBar").wait_for()
        cell = tf.locator(f"#groups button.value[data-name='{LOW}']")
        check("pasted on the other profile's input, it is a change waiting to be kept there", await cell.inner_text() == "4" and "edited" in await cell.get_attribute("class"), await tf.locator("#editsSaid").inner_text())
        await tf.locator("#editsSave").click()
        await tf.locator("#older .row").first.wait_for()
        check("and kept as a new version of that profile", await tf.locator(f"#groups button.value[data-name='{LOW}']").inner_text() == "4" and await tf.locator("#editsBar").is_hidden())
        await tf.locator("#clipDrop").click()
        check("Forget lets go of what was copied, and there is nothing to paste", await tf.locator("#clipNote").is_hidden() and await tf.locator("#groups .paste").count() == 0)
        if shots: await owner.screenshot(path=f"{shots}/39-team-edit.png", full_page=True)
        await tf.locator("#tree .node.profile button", has_text="White Schecter").click()
        await tf.locator("#oneName", has_text="White Schecter").wait_for()
        # A profile is everything that is one person's for a part: here two inputs, and the mix in the bus
        # they hear. Someone at the board sets the keys' sound and what is in that mix.
        # Sam's vocal is on input 8, as the lineup has it, and is in that mix too.
        IN1, IN8, IN9, IN11, IN12, IN13, IN14 = (f"console/input/{n}/" for n in (1, 8, 9, 11, 12, 13, 14))
        mix = {IN11 + "bus/5/level": -6, IN12 + "bus/5/level": -8, IN1 + "bus/5/level": -20, IN1 + "bus/5/on": False, IN8 + "bus/5/level": -12, IN11 + "own/eq/low-gain": "3"}
        await tf.evaluate("(values) => parent.postMessage({ type: 'set-many', plugin: 'sim-console', values, ref: 90003 }, '*')", mix)
        check("two more inputs have a sound, and a bus has a mix", await board_has(mix))
        await tf.locator("#byPerson").click()
        await tf.locator("#tree .node.person button", has_text="Alex").click()
        await tf.locator("#personProfile").click()
        await tf.locator("#makePart").select_option(label="Vocals"); await tf.locator("#makeName").fill("Keys")
        for n in ("11", "12"): await tf.locator(f"#makeInputs button[data-n='{n}']").click()
        await tf.locator("#makeEars button[data-n='5']").click()
        await tf.locator("#makeGroups label", has_text="Sends into the ears").wait_for()
        await tf.locator("#makeRead", has_text="Read 2 inputs and bus 5").wait_for()
        groups = [t.strip() for t in await tf.locator("#makeGroups label").all_inner_texts()]
        checked = await tf.locator("#makeGroups input:checked").evaluate_all("els => els.map(e => e.value)")
        check("with two inputs and a bus picked, each group is offered once for all of it, the mix among them", groups == ["Mute and fader (4)", "Sends (120)", "Sends into the ears (200)", "Gain and phantom power (4)", "dynamics (4)", "eq (6)", "strip (2)", "Bus mute and fader (2)", "Bus dynamics (2)", "Bus eq (3)", "Bus strip (1)"], str(groups))
        check("and the mix in their ears, with how the bus itself is set, is kept unless unchecked", checked == ["ears", "own/dynamics", "own/eq", "own/strip", "bus-own/dynamics", "bus-own/eq", "bus-own/strip"], str(checked))
        if shots: await owner.screenshot(path=f"{shots}/33-team-new-profile.png", full_page=True)
        await tf.locator("#makeRead").click()
        await tf.locator("#oneName", has_text="Keys").wait_for()
        read = await tf.locator("#oneRead").inner_text()
        heads = await tf.locator("#groups h3.place").all_inner_texts()
        check("it holds both inputs and every input's send into that bus", "from inputs 11 and 12 and bus 5" in read and "218 settings" in read, read)
        check("its settings are shown under each input and the bus", [" ".join(h.split()) for h in heads] == ["Input 11 Input 11", "Input 12 Input 12", "Bus 5 Bus 5"], str(heads))
        check("a send from an input nobody is on is called by that input's number and name, in a long group that starts closed", "1 Input 1 level-20" in await tf.locator("#groups details[data-group='ear/1/ears/number']").text_content() and await tf.locator("#groups details[data-group='ear/1/ears/number'][open]").count() == 0)
        people = " ".join((await tf.locator("#groups details[data-group='ear/1/ears/person']").inner_text()).split())
        anyone = " ".join((await tf.locator("#groups details[data-group='ear/1/ears/part']").inner_text()).split())
        check("a send from an input somebody is on is kept against that person and their part", "Sam, Vocals level -12" in people and "Sam, Electric level -90" in people and "Input" not in people, people)
        check("and once more for anyone on that part, for someone new to start from", "Vocals level -12" in anyone and "Sam" not in anyone, anyone)
        labels = [t.split("\n")[0].strip() for t in await tf.locator("#places label").all_inner_texts()]
        check("where it goes is chosen for each input and bus it holds", labels == ["Input, was 11", "Input, was 12", "Ears"] and await tf.locator("#places select").evaluate_all("els => els.map(e => e.value)") == ["11", "12", "5"], str(labels))
        # This week the keys are on inputs 13 and 14, and that person hears bus 6.
        await tf.locator("#places select[data-in='1']").select_option("13")
        await tf.locator("#places select[data-in='2']").select_option("14")
        await tf.locator("#places select[data-ear='1']").select_option("6")
        await tf.locator("#preview").click(); await tf.locator("#previewSummary").wait_for()
        said = await tf.locator("#previewSummary").inner_text(); changes = " ".join((await tf.locator("#previewChanges").inner_text()).split())
        check("its preview says what would change on every one of them", said == "6 settings would change on input 13 (Input 13), input 14 (Input 14) and bus 6. 196 already match.", said)
        check("under the input or bus each is on", "Input 13 Input 13 Sends into the ears bus 6 level -90 → -6" in changes and "Input 14 Input 14 Sends into the ears bus 6 level -90 → -8" in changes and "From people Sam, Vocals (input 8) level -90 → -12" in changes and "From the other inputs 1 Input 1 level -90 → -20 1 Input 1 on On → Off" in changes, changes)
        if shots: await owner.screenshot(path=f"{shots}/34-team-mix.png", full_page=True)
        await tf.locator("#apply").click(); await tf.locator("#applied").wait_for()
        moved = {IN13 + "bus/6/level": -6, IN14 + "bus/6/level": -8, IN1 + "bus/6/level": -20, IN1 + "bus/6/on": False, IN8 + "bus/6/level": -12, IN13 + "own/eq/low-gain": "3"}
        check("Apply puts the sound on the new inputs and the mix in the new bus, their own inputs' sends with them", await board_has(moved) and (await state("sim-console")).get(IN11 + "bus/6/level") == -90, await tf.locator("#applied").inner_text())
        await tf.locator("#undo").click(); await tf.locator("#undone").wait_for()
        check("and Undo puts all of it back", "Put back 6 settings" in await tf.locator("#undone").inner_text() and await board_has({IN8 + "bus/6/level": -90, IN13 + "bus/6/level": -90, IN14 + "bus/6/level": -90, IN1 + "bus/6/level": -90, IN1 + "bus/6/on": True, IN13 + "own/eq/low-gain": "0"}))
        # On the lineup it is headed for as many inputs and buses as it holds.
        await tf.locator("#tree .node.profile", has_text="Keys").locator("input").check()
        await tf.locator("#queue .item", has_text="Keys").wait_for()
        check("queued, it has a place to choose for each input and bus, starting where it was read from", await tf.locator("#queue .item", has_text="Keys").locator("select").evaluate_all("els => els.map(e => e.value)") == ["11", "12", "5"])
        await tf.locator("#queue .item", has_text="Keys").locator("select[data-in='2']").select_option("8")
        await tf.locator("#clashes .note").wait_for()
        check("and any of its inputs that something else is headed for is pointed out", "input 8" in await tf.locator("#clashes").inner_text())
        await tf.locator("#queue .item", has_text="Keys").locator("select[data-in='2']").select_option("12")
        await tf.locator("#clashes .note").wait_for(state="detached")
        # A person's level in somebody's ears follows the person. This week Sam sings on input 9, and
        # someone with no profile of their own yet is on input 8.
        await tf.locator("#queue .item", has_text="Lead vocal").locator("select").select_option("9")
        await tf.locator("#queue .item", has_text="Lead vocal").locator("select").evaluate("e => e.blur()")
        await tf.locator("#queue .item", has_text="Keys").locator("button.plain").click()
        await tf.locator("#places select[data-ear='1']").select_option("6")
        await tf.locator("#preview").click(); await tf.locator("#previewSummary").wait_for()
        changes = " ".join((await tf.locator("#previewChanges").inner_text()).split())
        check("Sam's level goes to the input Sam is on now, and the input Sam left is not touched", "Sam, Vocals (input 9) level -90 → -12" in changes and "input 8" not in changes and "8 Input 8" not in changes, changes)
        # Read again with Sam's level changed where Sam is now: it is Sam's level that differs.
        await tf.locator("#places select[data-ear='1']").select_option("5")
        await tf.evaluate("(values) => parent.postMessage({ type: 'set-many', plugin: 'sim-console', values, ref: 90004 }, '*')", {IN9 + "bus/5/level": -15})
        await board_has({IN9 + "bus/5/level": -15})
        await tf.locator("#again").click(); await tf.locator("#againSummary").wait_for()
        diff = " ".join((await tf.locator("#againOut").inner_text()).split())
        check("reading the mix again keeps the new level against Sam, and against the part", "Sam, Vocals level -12 → -15" in diff and "For anyone on a part Vocals level -12 → -15" in diff, diff)
        check("and what input 8 holds now is kept by its number, with nobody on it", "8 Input 8 level – → -12" in diff, diff)
        await tf.evaluate("(values) => parent.postMessage({ type: 'set-many', plugin: 'sim-console', values, ref: 90005 }, '*')", {IN9 + "bus/5/level": -90})
        await board_has({IN9 + "bus/5/level": -90})
        await tf.locator("#queue .item", has_text="Lead vocal").locator("select").select_option("8")
        await tf.locator("#queue .item", has_text="Lead vocal").locator("select").evaluate("e => e.blur()")
        # After a rehearsal: everyone who is on is compared with the board in one go, and kept in one go.
        # The keys were brightened, and Sam's vocal was turned up in the ears of whoever plays them.
        await tf.evaluate("(values) => parent.postMessage({ type: 'set-many', plugin: 'sim-console', values, ref: 90006 }, '*')", {IN11 + "own/eq/low-gain": "5", IN8 + "bus/5/level": -9})
        await board_has({IN11 + "own/eq/low-gain": "5", IN8 + "bus/5/level": -9})
        await tf.locator("#compareAll").click(); await tf.locator("#compareSummary").wait_for()
        summary = await tf.locator("#compareSummary").inner_text()
        keys_said = await tf.locator("#queue .item", has_text="Keys").locator(".result").inner_text()
        differing = await tf.locator("#queue .item .result", has_text="from what is saved").count()
        check("Compare all says for each profile that is on how far the board is from what is saved", keys_said == "3 settings differ from what is saved." and summary.startswith(f"{differing} of 3 profiles differ") and differing >= 1, f"{summary} | {keys_said}")
        await tf.locator("#allLabel").fill("After rehearsal")
        check("and offers to keep every one that differs", await tf.locator("#saveAll").inner_text() == f"Save {differing} new version{'s' if differing != 1 else ''}")
        await tf.locator("#saveAll").click(); await tf.locator("#allSaved").wait_for()
        check("each is saved as a new version, and says so", f"Saved {differing} new version" in await tf.locator("#allSaved").inner_text() and await tf.locator("#queue .item", has_text="Keys").locator(".result").inner_text() == "Saved as a new version.")
        check("the profile that is open shows its new version, with the one before it kept", "After rehearsal" in await tf.locator("#oneRead").inner_text() and await tf.locator("#older .row").count() == 1, await tf.locator("#oneRead").inner_text())
        await tf.locator("#compareAll").click(); await tf.locator("#compareSummary", has_text="Nothing differs").wait_for()
        check("compared again, the board has everyone as they are saved", await tf.locator("#queue .item .result", has_text="The board has it as saved.").count() == 3)
        if shots: await owner.screenshot(path=f"{shots}/36-team-compare-all.png", full_page=True)
        # A profile can be far more than one document holds: sixteen inputs with everything about them, and
        # eight buses with every input's send into each. Two versions of that are kept in pages.
        async def kept():
            return await tf.evaluate("""() => new Promise((done) => {
                const ref = 99000 + Math.floor(Math.random() * 900);
                addEventListener('message', function on(e) {
                    if (e.data?.type !== 'docs' || e.data.ref !== ref) return;
                    removeEventListener('message', on);
                    done(e.data.docs.map((d) => [d.id, d.doc.kind, d.doc.profile || '', new TextEncoder().encode(JSON.stringify(d.doc)).length, (d.doc.versions || []).length]));
                });
                parent.postMessage({ type: 'docs', ref }, '*');
            })""")
        await tf.locator("#tree .node.person button", has_text="Alex").click()
        await tf.locator("#personProfile").click(); await tf.locator("#makeName").fill("Everything")
        for n in range(17, 33): await tf.locator(f"#makeInputs button[data-n='{n}']").click()
        for n in range(9, 17): await tf.locator(f"#makeEars button[data-n='{n}']").click()
        await tf.locator("#makeRead", has_text="Read 16 inputs and 8 buses").wait_for()
        await tf.locator("#makeGroups label", has_text="Sends into the ears").wait_for()
        await tf.locator("#makeNone").click()
        none = await tf.locator("#makeGroups input:checked").count()
        await tf.locator("#makeAll").click()
        check("every group is unchecked or checked at once", none == 0 and await tf.locator("#makeGroups input:checked").count() == await tf.locator("#makeGroups input").count())
        await tf.locator("#makeRead").click(); await tf.locator("#oneName", has_text="Everything").wait_for()
        read = await tf.locator("#oneRead").inner_text()
        check("sixteen inputs and eight buses are read into one profile", "2368 settings" in read, read)
        await tf.evaluate("(values) => parent.postMessage({ type: 'set-many', plugin: 'sim-console', values, ref: 90007 }, '*')", {"console/input/17/own/eq/low-gain": "2"})
        await board_has({"console/input/17/own/eq/low-gain": "2"})
        await tf.locator("#again").click(); await tf.locator("#againSummary", has_text="1 setting differs").wait_for()
        await tf.locator("#againLabel").fill("Second"); await tf.locator("#againSave").click()
        await tf.locator("#oneRead", has_text="Second").wait_for()
        await tf.locator("#older .row").wait_for()
        # What the hub sends this page about its documents is written down, to see what it asks for and when.
        await tf.evaluate("""() => {
            window.__sent = [];
            addEventListener('message', (e) => {
                if (e.data?.type === 'docs') window.__sent.push({ names: !!e.data.names, ids: e.data.ids || null, got: (e.data.docs || []).map((d) => d.id) });
            });
        }""")
        async def again():
            # The page asks for what is kept from the top, as it does when its link to the hub comes back:
            # the names, then every document that is not a page. Done when all of those have been answered.
            start = await tf.evaluate("() => window.__sent.length")
            await tf.evaluate("() => parent.postMessage({ type: 'docs', names: true, ref: 98000 + Math.floor(Math.random() * 900) }, '*')")
            await tf.wait_for_function("""(start) => {
                const since = window.__sent.slice(start), names = since.find((m) => m.names);
                if (!names) return false;
                const had = new Set(since.filter((m) => m.ids).flatMap((m) => m.ids));
                return names.got.filter((id) => !id.startsWith('page-')).every((id) => had.has(id));
            }""", arg=start)
            return start
        sent_since = lambda start: tf.evaluate("(start) => window.__sent.slice(start)", start)
        pages_in = lambda sent: sorted(i for m in sent if m["ids"] is not None for i in m["got"] if i.startswith("page-"))
        # The page shows the new version at once and the hub is told behind it. Asking the hub for everything
        # again makes the page read it all again, which may be before the hub has the new version.
        await again()
        await tf.locator("#oneRead", has_text="2368 settings").wait_for()
        read = await tf.locator("#oneRead").inner_text()
        check("reading everything again while a save is on its way does not put the page back to what the hub had", "Second" in read and await tf.locator("#older .row").count() == 1, read)
        held = await kept()
        for _ in range(100):
            if any(d[0] == "profile-everything" and d[4] == 2 for d in held): break
            await owner.wait_for_timeout(100); held = await kept()
        mine = [d for d in held if d[0] == "profile-everything" or d[2] == "profile-everything"]
        pages = [d for d in mine if d[1] == "values"]
        check("two versions of it are more than one document holds, so the hub keeps it in pages, each within what a document can be", len(pages) >= 1 and sum(d[3] for d in mine) > 64 * 1024 and all(d[3] < 64 * 1024 for d in held) and any(d[0] == "profile-everything" and d[4] == 2 for d in mine), str(mine))
        # Read again now that the hub has all of it: this time the page shows the hub's own copy. It is not
        # sent everything. It takes the names, then every document but the pages, then the pages of the one
        # profile that is open.
        start = await again()
        await tf.locator("#oneRead", has_text="2368 settings").wait_for()
        read = await tf.locator("#oneRead").inner_text()
        check("read back from the hub, the profile is whole", "Second" in read and "could not be found" not in read and await tf.locator("#older .row").count() == 1 and await tf.locator("#loading").is_hidden(), read)
        sent = await sent_since(start)
        listed = [m for m in sent if m["names"]]; named = [m for m in sent if m["ids"] is not None]
        rest = sorted(i for i in listed[0]["got"] if not i.startswith("page-"))
        its = sorted(d[0] for d in held if d[1] == "values" and d[2] == "profile-everything")
        check("opening, the page is sent the names and then every document but the pages, a few at a time", len(listed) == 1 and "team" in rest and "profile-everything" in rest and sorted(i for m in named for i in m["ids"] if not i.startswith("page-")) == rest and all(len(m["ids"]) <= 25 for m in named), str([[m["names"], len(m["ids"] or [])] for m in sent]))
        check("then the pages of the profile that is open, and nothing else", len(its) >= 1 and pages_in(sent) == its, f"{its} | {[m['got'] for m in named]}")
        # With another profile open, its pages stay at the hub until something wants them.
        await tf.locator("#tree .node.profile button", has_text="White Schecter").click()
        await tf.locator("#oneName", has_text="White Schecter").wait_for()
        start = await again()
        await tf.locator("#oneName", has_text="White Schecter").wait_for()
        await owner.wait_for_timeout(300)
        check("with another profile open, none of the big one's pages are sent", pages_in(await sent_since(start)) == [], str(await sent_since(start)))
        # Put on the lineup and previewed with everyone, they are sent then, and the preview is of all of it.
        await tf.locator("#tree .node.profile", has_text="Everything").locator("input").check()
        await tf.locator("#queue .item", has_text="Everything").wait_for()
        # The board is made to differ in one setting that is kept in a page, so a preview of part of it would miss it.
        await tf.evaluate("(values) => parent.postMessage({ type: 'set-many', plugin: 'sim-console', values, ref: 90031 }, '*')", {"console/input/17/own/eq/low-gain": "0"})
        await board_has({"console/input/17/own/eq/low-gain": "0"})
        await tf.locator("#previewAll").click(); await tf.locator("#allSummary").wait_for()
        said = await tf.locator("#queue .item", has_text="Everything").locator(".result").inner_text()
        check("previewed with the lineup, its pages are sent then and all of it is compared with the board", pages_in(await sent_since(start)) == its and "would change" in said and "failed" not in said, said)
        await tf.evaluate("(values) => parent.postMessage({ type: 'set-many', plugin: 'sim-console', values, ref: 90032 }, '*')", {"console/input/17/own/eq/low-gain": "2"})
        await board_has({"console/input/17/own/eq/low-gain": "2"})
        await tf.locator("#tree .node.profile", has_text="Everything").locator("input").uncheck()
        await tf.locator("#queue .item", has_text="Everything").wait_for(state="detached")
        await tf.locator("#tree .node.profile button", has_text="Everything").click()
        await tf.locator("#oneRead", has_text="2368 settings").wait_for()
        await tf.locator("#older .row button", has_text="Use this one").click()
        await tf.locator("#oneRead:not(:has-text('Second'))").wait_for()
        await tf.locator("#preview").click(); await tf.locator("#previewSummary").wait_for()
        said = await tf.locator("#previewSummary").inner_text()
        check("the older version, whichever of them is in pages, previews as one setting to change among all of them", said.startswith("1 setting would change on input 17") and said.endswith("2271 already match."), said)
        await tf.locator("#apply").click(); await tf.locator("#applied").wait_for()
        check("and Apply puts it back", await board_has({"console/input/17/own/eq/low-gain": "0"}), await tf.locator("#applied").inner_text())
        await tf.locator("#remove").click(); await tf.locator("#remove", has_text="Confirm remove").click()
        await tf.locator("#tree .node.profile", has_text="Everything").wait_for(state="detached")
        await owner.wait_for_timeout(300)
        left = [d for d in await kept() if d[2] in ("profile-everything", "undo-profile-everything") or d[0] in ("profile-everything", "undo-profile-everything")]
        check("removed, its pages and its way back go with it", left == [], str(left))
        # What is somebody's is more than channels: the bus they hear has a level and a sound of its own, and
        # an effect can be theirs. A singer's channel, their ears and their reverb are one profile.
        chain = {"console/bus/7/fader": -4, "console/bus/7/own/eq/low-gain": "2", "console/section/fx/2/model/name": "DELAY", "console/section/fx/2/par/time": "2.5"}
        await tf.evaluate("(values) => parent.postMessage({ type: 'set-many', plugin: 'sim-console', values, ref: 90008 }, '*')", chain)
        await board_has(chain)
        await tf.locator("#tree .node.person button", has_text="Sam").click()
        await tf.locator("#personProfile").click(); await tf.locator("#makeName").fill("Vocal chain")
        offered = await tf.locator("#makeSections button").all_inner_texts()
        check("the board's other sections are offered by the names the board gives them", [" ".join(t.split()) for t in offered] == ["dca 1", "dca 2", "fx 1", "fx 2", "fx 3", "fx 4"], str(offered))
        await tf.locator("#makeInputs button[data-n='20']").click()
        await tf.locator("#makeEars button[data-n='7']").click()
        await tf.locator("#makeSections button[data-n='fx/2']").click()
        await tf.locator("#makeRead", has_text="Read input 20 and bus 7 and fx 2").wait_for()
        await tf.locator("#makeGroups label", has_text="Other sections (3)").wait_for()
        check("an effect is taken whole unless unchecked, and a bus's own mute and fader only when asked for", await tf.locator("#makeGroups label", has_text="Other sections").locator("input").is_checked() and not await tf.locator("#makeGroups label", has_text="Bus mute and fader").locator("input").is_checked())
        await tf.locator("#makeGroups label", has_text="Bus mute and fader").locator("input").check()
        await tf.locator("#makeRead").click(); await tf.locator("#oneName", has_text="Vocal chain").wait_for()
        read = await tf.locator("#oneRead").inner_text()
        heads = [" ".join(h.split()) for h in await tf.locator("#groups h3.place").all_inner_texts()]
        check("the profile holds the input, the bus itself and the effect", "from input 20 and bus 7 and fx 2" in read and heads == ["Input 20 Input 20", "Bus 7 Bus 7", "fx 2"], f"{read} {heads}")
        labels = [t.split("\n")[0].strip() for t in await tf.locator("#places label").all_inner_texts()]
        check("and each can be put somewhere else of its own kind: an effect on any other effect", labels == ["Input", "Ears", "fx"] and await tf.locator("#places select[data-sec='1'] option").evaluate_all("els => els.map(e => e.value)") == ["fx/1", "fx/2", "fx/3", "fx/4"], str(labels))
        await tf.locator("#places select[data-in='1']").select_option("21")
        await tf.locator("#places select[data-ear='1']").select_option("8")
        await tf.locator("#places select[data-sec='1']").select_option("fx/4")
        await tf.locator("#preview").click(); await tf.locator("#previewSummary").wait_for()
        said = await tf.locator("#previewSummary").inner_text(); changes = " ".join((await tf.locator("#previewChanges").inner_text()).split())
        check("its preview is of the other input, the other bus and the other effect", said.startswith("4 settings would change on input 21 (Input 21), bus 8 and fx 4."), said)
        check("with the bus's own settings under the bus, and the effect's under the effect", "Bus 8 Bus 8 Mute and fader fader 0 → -4 eq low-gain 0 → 2" in changes and "fx 4 model name REVERB → DELAY par time 1.5 → 2.5" in changes, changes)
        if shots: await owner.screenshot(path=f"{shots}/37-team-bus-and-effect.png", full_page=True)
        await tf.locator("#apply").click(); await tf.locator("#applied").wait_for()
        there = {"console/bus/8/fader": -4, "console/bus/8/own/eq/low-gain": "2", "console/section/fx/4/model/name": "DELAY", "console/section/fx/4/par/time": "2.5"}
        check("Apply sets the bus and the effect it was pointed at", await board_has(there), await tf.locator("#applied").inner_text())
        await tf.locator("#undo").click(); await tf.locator("#undone").wait_for()
        check("and Undo puts them back", await board_has({"console/bus/8/fader": 0, "console/bus/8/own/eq/low-gain": "0", "console/section/fx/4/model/name": "REVERB", "console/section/fx/4/par/time": "1.5"}))
        await tf.locator("#tree .node.profile", has_text="Vocal chain").locator("input").check()
        await tf.locator("#queue .item", has_text="Vocal chain").wait_for()
        check("on the lineup it is headed for an input, a bus and an effect", await tf.locator("#queue .item", has_text="Vocal chain").locator("select").evaluate_all("els => els.map(e => e.value)") == ["20", "7", "fx/2"])
        await tf.locator("#remove").click(); await tf.locator("#remove", has_text="Confirm remove").click()
        await tf.locator("#tree .node.profile", has_text="Vocal chain").wait_for(state="detached")
        await tf.locator("#queue .item", has_text="Vocal chain").wait_for(state="detached")
        # A plan says who is down for what. Given one, the screen offers the lineup that would make.
        check("with no plan given to the screen, the lineup says nothing of one", await tf.locator("#planRow").is_hidden())
        await admin("/admin/api/screen/connections", {"id": "team", "drivers": ["sim-console", "sim-plan"], "confirm": OWNER_PIN})
        await owner.goto(base + "/s/team"); await owner.wait_for_timeout(1200)
        tf = next((f for f in owner.frames if "/screens/team/" in f.url), None)
        await tf.locator("#planRow").wait_for()
        check("given a plan, the lineup says what the next occasion is and how many positions are filled", (await tf.locator("#planSaid").inner_text()).startswith("Sunday morning, ") and (await tf.locator("#planSaid").inner_text()).endswith(": 5 positions filled."), await tf.locator("#planSaid").inner_text())
        before = await tf.locator("#queue .item b").all_inner_texts()
        await tf.locator("#fromPlan").click(); await tf.locator("#planSummary").wait_for()
        rows = [" ".join(t.split()) for t in await tf.locator("#planRows > div").all_inner_texts()]
        check("nobody on the plan is anybody here yet, and it says what to do about each", await tf.locator("#planSummary").inner_text() == "The plan has 6 positions. 0 have a profile to put on." and rows[0].startswith("Ada Okafor, Vocals Not put on: nobody here is Ada Okafor.") and rows[5] == "Eli Stone, Slides Not put on: declined", str(rows))
        check("looking is not changing: the lineup is as it was", await tf.locator("#queue .item b").all_inner_texts() == before and "taken off: " in await tf.locator("#planOff").inner_text())
        # Sam is who the plan calls Ada Okafor, and Electric is what the plan calls Acoustic guitar. Vocals
        # is called the same in both, so nothing has to be said about it.
        await tf.locator("#byPerson").click()
        await tf.locator("#tree .node.person button", has_text="Sam").click()
        names = await tf.locator("#personPlan option").all_inner_texts()
        check("a person is linked to someone on the plan, chosen by name", names == ["Whoever has this name", "Ada Okafor", "Ben Ruiz", "Chloe Tan", "Dev Patel", "Eli Stone"], str(names))
        await tf.locator("#personPlan").select_option(label="Ada Okafor"); await tf.locator("#personPlan").evaluate("e => e.blur()")
        await tf.locator("#byPart").click()
        await tf.locator("#tree .node.part button", has_text="Electric").click()
        await tf.locator("#partPosition").select_option("Acoustic guitar"); await tf.locator("#partPosition").evaluate("e => e.blur()")
        await tf.locator("#partPositions .chip", has_text="Acoustic guitar").wait_for()
        check("a part is said to stand for a position on the plan, and that position is no longer offered", "Acoustic guitar" not in await tf.locator("#partPosition option").all_inner_texts())
        await tf.locator("#fromPlan").click(); await tf.locator("#planSummary").wait_for()
        rows = [" ".join(t.split()) for t in await tf.locator("#planRows > div").all_inner_texts()]
        check("two positions on the plan are two profiles: the usual one for each part", await tf.locator("#planSummary").inner_text() == "The plan has 6 positions. 2 have a profile to put on." and rows[:2] == ["Ada Okafor, Vocals Lead vocal (Sam, Vocals)", "Ada Okafor, Acoustic guitar White Schecter (Sam, Electric)"], str(rows))
        check("and what the plan does not have would come off", await tf.locator("#planOff").inner_text() == "Not on the plan, so taken off: Keys.")
        if shots: await owner.screenshot(path=f"{shots}/38-team-from-plan.png", full_page=True)
        await tf.locator("#usePlan").click()
        await tf.locator("#queue .item", has_text="Keys").wait_for(state="detached")
        now = await tf.locator("#queue .item").evaluate_all("els => els.map(e => [e.querySelector('b').textContent, e.querySelector('select').value])")
        check("Use this lineup makes it the lineup, and what was already on stays headed where it was", now == [["White Schecter", "7"], ["Lead vocal", "8"]], str(now))
        # The other guitar is swapped in by hand. Filling from the plan again keeps it.
        await tf.locator("#tree .node.profile", has_text="Black G&L").locator("input").check()
        await tf.locator("#queue .item", has_text="Black G&L").wait_for()
        await tf.locator("#fromPlan").click(); await tf.locator("#planSame").wait_for()
        rows = [" ".join(t.split()) for t in await tf.locator("#planRows > div").all_inner_texts()]
        check("a profile swapped in by hand for the same part is the one the plan keeps", rows[1] == "Ada Okafor, Acoustic guitar Black G&L (Sam, Electric)" and await tf.locator("#usePlan").count() == 0, str(rows))
        await tf.locator("#byPart").click()
        # A part with profiles tagged with it, or a person who has some, is not removed from under them.
        await tf.locator("#tree .node.part button", has_text="Electric").click()
        await tf.locator("#partRemove").click()
        check("a part that profiles are tagged with is not removed", "Not removed" in await tf.locator("#partSaid").inner_text() and await tf.locator("#tree .node.part button", has_text="Electric").count() == 1)
        # On a phone the same three things are one under another.
        await owner.set_viewport_size(phone_size); await owner.wait_for_timeout(300)
        cols = [await tf.locator(s).bounding_box() for s in ("#treeCard", "#middle", "#lineupCard")]
        check("on a phone the team, what is selected and the lineup are one under another", cols[0]["y"] + cols[0]["height"] <= cols[1]["y"] and cols[1]["y"] + cols[1]["height"] <= cols[2]["y"] and cols[0]["x"] == cols[1]["x"], str(cols))
        if shots: await owner.screenshot(path=f"{shots}/32-team-phone.png", full_page=True)
        await tf.locator("#partProfile").click(); await tf.locator("#makeInputs button[data-n='48']").wait_for()
        wide = await tf.evaluate("() => [document.documentElement.clientWidth, Math.max(...[...document.querySelectorAll('#makeInputs button, #makeEars button')].map(b => b.getBoundingClientRect().right)), Math.min(...[...document.querySelectorAll('#makeInputs button')].map(b => b.getBoundingClientRect().height))]")
        check("and the inputs and buses to pick from wrap inside it, each big enough for a thumb", wide[1] <= wide[0] and wide[2] >= 44, str(wide))
        if shots: await owner.screenshot(path=f"{shots}/35-team-new-profile-phone.png", full_page=True)
        await tf.locator("#makeBack").click()
    await owner.set_viewport_size(phone_size)


browser_test(story)
