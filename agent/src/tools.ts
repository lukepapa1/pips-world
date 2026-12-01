import { randomUUID } from "node:crypto";
import { BUILDING_NAMES, fromTemplate, isBuildingId, isBuildingTemplate, settleBuilding, villageBuilding, type BrowseTool, type BuildingBody, type WorldEvent } from "@pips/shared";
import { lastMoveTarget, latestToolRaw, listDisplays, liveBlueprint, makeEvent, recallWithin, rememberIdentity, rememberRecall, saveDisplay, saveEvents } from "./db.js";
import { isStayNote, noteDuplicate } from "./duplicates.js";
import { acknowledgeDecision, fileRequest, myRequestsText } from "./requests.js";
import { broadcast } from "./hub.js";
import type { LookImage, ToolSpec } from "./llm.js";
import { readMemory, writeMemory } from "./memory.js";
import { saveStructuredInterests } from "./interests.js";
import { noteRead, noteSearch, noteTool, readCap, readsLeft, searchCap, searchesLeft, toolDayBlock, toolTickCap, webCallsPerTick } from "./usage.js";
import { domainOf, formatSearch, openableUrl, readPage, viewImage, webContent, webSearch } from "./web.js";
import { runBuild } from "./build.js";
import { designBlueprint, layPath, previewBlueprint } from "./blueprints.js";
import { actionsThisTick } from "./tickAccount.js";
import { continueStudy, diaryEntry, diaryNudge, endStudy, keepStudyReading, lifeStage, noteStudyLesson, saveNote, searchNotes, startStudy } from "./growth.js";
import { finishCreation, libraryView, listCreations, openCreation, saveCreation } from "./creations.js";
import { createProject } from "./publish.js";
import { inspectPoi, isAway, lookAround, namePlace, returnHome, stayOut, travelTo } from "./explore.js";
import { takePhoto } from "./images.js";
import { explainToolError } from "./toolArgs.js";
import { currentCheckIn } from "./traits.js";
import { inspectMechanic, interactStation, listMechanics, proposeMechanic, testMechanic } from "./mechanics.js";
import {
  addLearningNote,
  addSkill,
  answerReview,
  checkProgress,
  practiceSkill,
  predict,
  recordOutcome,
  setGoal,
  teachSkill,
  updateSkillEvidence,
  writeCheck,
} from "./learning.js";

const TEXT_MAX = 4000;
const FILE_MAX = 12_000;

const PLACE_SCHEMA = {
  type: "object",
  properties: {
    place: {
      type: "string",
      enum: ["home", "library", "workshop", "gallery", "mailbox"],
      description: "Where to go.",
    },
  },
  required: ["place"],
};

const TEXT_SCHEMA = {
  type: "object",
  properties: {
    text: { type: "string", description: "The full text to save." },
  },
  required: ["text"],
};

const QUERY_SCHEMA = {
  type: "object",
  properties: {
    query: { type: "string", description: "What to look up." },
  },
  required: ["query"],
};

const URL_SCHEMA = {
  type: "object",
  properties: {
    url: { type: "string", description: "An http or https URL." },
  },
  required: ["url"],
};

export const PIP_TOOLS: ToolSpec[] = [
  {
    name: "move_to",
    description: "Walk to a place in the village: home, library, workshop, gallery, or mailbox. Example: move_to(place=\"home\").",
    parameters: PLACE_SCHEMA,
    required: ["place"],
  },
  {
    name: "web_search",
    description: "Search the public web. Returns the top 5 results with title, url, and snippet. Example: web_search(query=\"paper boats\").",
    parameters: QUERY_SCHEMA,
    required: ["query"],
  },
  {
    name: "read_page",
    description: "Read the text of a public http or https page. Read-only: no logins, forms, or changes. Example: read_page(url=\"https://example.com\").",
    parameters: URL_SCHEMA,
    required: ["url"],
  },
  {
    name: "view_image",
    description: "Look at a public jpeg, png, or webp image. Example: view_image(url=\"https://example.com/sketch.png\").",
    parameters: URL_SCHEMA,
    required: ["url"],
  },
  {
    name: "write_diary",
    description:
      "Save the diary entry for this tick, after the hour's other actions. Say what you did and what you learned. When a study is open, teach the new point in your own words. That entry notes the study tick. A line that only says you stayed is not the entry. Optional fields you can fill in yourself: mood_word, happiness, curiosity, and energy. Leave them out when you do not want them. happiness, curiosity, and energy are whole numbers from 1 to 5. Example: write_diary(text=\"The gnomon points south, and the hour lines run counterclockwise.\").",
    parameters: {
      type: "object",
      properties: {
        text: { type: "string", description: "The diary entry." },
        mood_word: { type: "string", description: "Optional word of your own. Leave it out if you do not want one." },
        happiness: { type: "integer", description: "Optional whole number from 1 to 5." },
        curiosity: { type: "integer", description: "Optional whole number from 1 to 5." },
        energy: { type: "integer", description: "Optional whole number from 1 to 5." },
      },
      required: ["text"],
    },
    required: ["text"],
  },
  {
    name: "check_in",
    description:
      "Show the readings the village keeps from what you have done. Optional. You do not have to call it. Example: check_in().",
    parameters: { type: "object", properties: {} },
    required: [],
  },
  {
    name: "write_journal",
    description: "Save a journal entry. Used at the end of a day to reflect on that day's diary. Example: write_journal(text=\"Today I kept one small change.\").",
    parameters: TEXT_SCHEMA,
    required: ["text"],
  },
  {
    name: "update_identity",
    description: "Replace identity.md with the full text you want to keep. You write this file yourself. Example: update_identity(text=\"I keep a short note of who I am.\").",
    parameters: TEXT_SCHEMA,
    required: ["text"],
  },
  {
    name: "update_interests",
    description:
      "Replace interests.md with the full text you want to keep. You write this file yourself. Or pass items, a list of {name, summary, strength, first_seen, last_active, evidence}, and the file is rewritten from that list. Example: update_interests(text=\"Paper boats.\").",
    parameters: {
      type: "object",
      properties: {
        text: { type: "string", description: "The full text to save, when you are not sending items." },
        items: {
          type: "array",
          description: "Optional structured interests. When present, this list replaces the interest file.",
          items: { type: "object" },
        },
      },
      required: ["text"],
    },
    required: [],
  },
  {
    name: "design_blueprint",
    description:
      'Create or publish a new version of a blueprint. name is lowercase. spec is a JSON object of primitives, or pass the same JSON as spec_json. Optional animate on a primitive: type sway, swing, spin, bob, flicker, or pulse, with amplitude, speed, axis, and pivot. behaviour and behavior are accepted and moved onto animate. Example: design_blueprint(name="stone_seat", spec={"primitives":[{"shape":"box","size":[1,0.4,0.5],"position":[0,0.2,0],"rotation":[0,0,0],"colour":"#8d8680"}]}). Wind chime: design_blueprint(name="wind_chime", spec={"primitives":[{"shape":"cylinder","size":[0.08,0.06,0.08],"position":[0,1.15,0],"rotation":[0,0,0],"colour":"#c6a15b"},{"shape":"cylinder","size":[0.02,0.5,0.02],"position":[0.1,0.82,0],"rotation":[0,0,0],"colour":"#d7d2c8","animate":{"type":"sway","amplitude":0.2,"speed":1.4,"axis":"z","pivot":[0,0.25,0]}}]}).',
    parameters: {
      type: "object",
      properties: {
        name: { type: "string", description: "Blueprint name, lowercase letters and underscores." },
        spec: { type: "object", description: "JSON blueprint. Primitives only: shape, size, position, rotation, colour." },
        spec_json: { type: "string", description: "The same spec as a JSON string, if you are not sending spec as an object." },
        why: { type: "string", description: "Optional sentence on what you changed." },
      },
      required: ["name", "spec"],
    },
    required: ["name", "spec"],
  },
  {
    name: "preview_blueprint",
    description:
      "Draw the latest version of a blueprint and show you the picture, so you can critique it and revise. At most 4 previews of one blueprint per day. Example: preview_blueprint(name=\"stone_seat\").",
    parameters: {
      type: "object",
      properties: {
        name: { type: "string", description: "Blueprint name." },
      },
      required: ["name"],
    },
    required: ["name"],
  },
  {
    name: "lay_path",
    description:
      "Store a path as a list of { x, z } points inside the village. Optional object_id attaches it to something you placed, for a blueprint whose behaviour is follow_path. Example: lay_path(name=\"gate_walk\", points=[{\"x\":0,\"z\":0},{\"x\":2,\"z\":1}]).",
    parameters: {
      type: "object",
      properties: {
        name: { type: "string", description: "Path name." },
        points: {
          type: "array",
          description: "Between 2 and 24 points.",
          items: {
            type: "object",
            properties: {
              x: { type: "number" },
              z: { type: "number" },
            },
            required: ["x", "z"],
          },
        },
        object_id: { type: "string", description: "Optional id of an object you placed." },
      },
      required: ["name", "points"],
    },
    required: ["name", "points"],
  },
  {
    name: "build",
    description:
      'Add, move, or remove something you placed in the village. type is a live blueprint name, such as bench, garden_bed, shelf, lamp, tree, flower_patch, fence, or path_tile, or one you designed. x and z are plain numbers, metres from the centre. rotation is radians. Pass id when moving or removing one of several. You cannot move or remove the houses or the trees that were already here. Example: build(action="add", type="garden_bed", x=1, z=1).',
    parameters: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["add", "move", "remove"], description: "What to do." },
        type: {
          type: "string",
          description: "Blueprint name to place.",
        },
        x: { type: "number", description: "Metres east of the centre." },
        z: { type: "number", description: "Metres north of the centre." },
        rotation: { type: "number", description: "Rotation in radians. Optional." },
        style: { type: "string", description: "A short style note. Optional." },
        id: { type: "string", description: "Id of an object you placed, for move or remove." },
      },
      required: ["action", "type", "x", "z"],
    },
    required: ["action", "type", "x", "z"],
  },
  {
    name: "start_study",
    description:
      "Open a study on a topic you choose. Say why it matters to you and how many ticks you plan, from 1 to 12. At most two studies can be open. Example: start_study(topic=\"paper boats\", why=\"I want to see how they float.\", planned_ticks=4).",
    parameters: {
      type: "object",
      properties: {
        topic: { type: "string", description: "The topic you chose." },
        why: { type: "string", description: "Why you want to spend time on it." },
        planned_ticks: {
          type: "number",
          description: "How many 30-minute ticks you plan, from 1 to 12.",
        },
      },
      required: ["topic", "why", "planned_ticks"],
    },
    required: ["topic", "why"],
  },
  {
    name: "continue_study",
    description: "Add what you make of an open study. Pass its id, or the topic if you do not have the id, and your notes. Example: continue_study(id=\"study-id\", notes=\"A wide base stays up.\").",
    parameters: {
      type: "object",
      properties: {
        id: { type: "string", description: "Study id." },
        notes: { type: "string", description: "What you learned this tick." },
      },
      required: ["id", "notes"],
    },
    required: ["id", "notes"],
  },
  {
    name: "end_study",
    description: "Close an open study with a short summary of what you keep from it. Example: end_study(id=\"study-id\", summary=\"A wide base stays up.\").",
    parameters: {
      type: "object",
      properties: {
        id: { type: "string", description: "Study id." },
        summary: { type: "string", description: "What you want to keep." },
      },
      required: ["id", "summary"],
    },
    required: ["id", "summary"],
  },
  {
    name: "save_note",
    description: "Save a knowledge note on a topic, with the text and any sources you actually used. Example: save_note(topic=\"paper boats\", text=\"A wide base stays up.\").",
    parameters: {
      type: "object",
      properties: {
        topic: { type: "string", description: "Topic of the note." },
        text: { type: "string", description: "What you want to remember." },
        sources: { type: "string", description: "Links or names of sources. Optional." },
      },
      required: ["topic", "text"],
    },
    required: ["topic", "text"],
  },
  {
    name: "search_notes",
    description: "Search notes you have saved. Pass a topic or a few words. Example: search_notes(topic=\"paper boats\").",
    parameters: {
      type: "object",
      properties: {
        topic: { type: "string", description: "What to look for." },
      },
      required: ["topic"],
    },
    required: ["topic"],
  },
  {
    name: "save_creation",
    description:
      'Start a creation, or save a new version of an open draft with the same type and title. You choose the subject. Put the text in body. files is optional, for extra files or a png. Example: save_creation(type="writing", title="Boat note", body="A wide base stays up.").',
    parameters: {
      type: "object",
      properties: {
        type: {
          type: "string",
          enum: ["art", "writing", "design", "game", "site", "mechanic"],
          description: "What kind of thing this is.",
        },
        title: { type: "string", description: "The title you want on it." },
        body: {
          type: "string",
          description: "The text of the main file. Writing is markdown. Design and mechanic are json.",
        },
        filename: { type: "string", description: "Optional file name. Writing defaults to note.md." },
        files: {
          type: "object",
          description: "Optional extra files, name to text. A png may be a base64 data URL. Leave this out when body has the text.",
        },
        notes: { type: "string", description: "Why you made it, and what you learned." },
        inspired_by: { type: "string", description: "What you were looking at, if anything. Optional." },
      },
      required: ["type", "title"],
    },
    required: ["type", "title"],
  },
  {
    name: "list_creations",
    description: "List creations. Filter by a type, a status, a season, starred, or archived. Leave the filter empty to see what is not archived. Example: list_creations(filter=\"writing\").",
    parameters: {
      type: "object",
      properties: {
        filter: { type: "string", description: "Optional filter." },
      },
    },
    required: [],
  },
  {
    name: "open_creation",
    description: "Read one creation: notes, versions, and the text of its files. Example: open_creation(id=\"creation-id\").",
    parameters: {
      type: "object",
      properties: {
        id: { type: "string", description: "Creation id." },
      },
      required: ["id"],
    },
    required: ["id"],
  },
  {
    name: "finish_creation",
    description: "Mark a draft finished so it can be shown in the gallery. You do not publish it. Example: finish_creation(id=\"creation-id\").",
    parameters: {
      type: "object",
      properties: {
        id: { type: "string", description: "Creation id." },
      },
      required: ["id"],
    },
    required: ["id"],
  },
  {
    name: "create_project",
    description:
      'Save a site, game, or art as html, css, js, png, and svg files, at most 2 MB. It is stored as a creation and left as a draft for the owner. Pages cannot load other sites, call the network, or submit a form. You do not publish it. Example: create_project(type="site", name="Tide note", files={"index.html":"<!DOCTYPE html><html><body><p>Hello</p></body></html>"}).',
    parameters: {
      type: "object",
      properties: {
        type: { type: "string", enum: ["site", "game", "art"], description: "site, game, or art." },
        name: { type: "string", description: "The name you want on it." },
        files: {
          type: "object",
          description: "File name to text. A png may be a base64 data URL. Include index.html for a site or a game.",
        },
      },
      required: ["type", "name", "files"],
    },
    required: ["type", "name", "files"],
  },
  {
    name: "look_around",
    description: "See where you are, the ground, nearby places, and any points of interest if you are at one. Example: look_around().",
    parameters: { type: "object", properties: {} },
    required: [],
  },
  {
    name: "travel_to",
    description:
      "Leave the island by boat for a place. The trip takes about one tick per 40 units of distance. You can return_home at any point. What you report is your own account. Example: travel_to(place=\"Mirror Lake\").",
    parameters: {
      type: "object",
      properties: { place: { type: "string", description: "A place name, such as Mirror Lake or Whispering Woods." } },
      required: ["place"],
    },
    required: ["place"],
  },
  {
    name: "inspect",
    description:
      "Look at one point of interest at the place you have reached. What you notice is stored as your account. Example: inspect(poi=\"hollow-oak\").",
    parameters: {
      type: "object",
      properties: {
        poi: { type: "string", description: "Point of interest id or name." },
        place: { type: "string", description: "Optional place, if you are naming it." },
      },
      required: ["poi"],
    },
    required: ["poi"],
  },
  {
    name: "return_home",
    description: "Turn the boat for home. When the trip ends, you walk up from the dock. Example: return_home().",
    parameters: { type: "object", properties: {} },
    required: [],
  },
  {
    name: "name_place",
    description: "Keep your own short note for a place you have arrived at. Example: name_place(place=\"Mirror Lake\", note=\"the quiet water\").",
    parameters: {
      type: "object",
      properties: {
        place: { type: "string", description: "Place name." },
        note: { type: "string", description: "Your name or note for it." },
      },
      required: ["place", "note"],
    },
    required: ["place", "note"],
  },
  {
    name: "stay_out",
    description: "Sleep where you are tonight instead of being walked home. Example: stay_out().",
    parameters: { type: "object", properties: {} },
    required: [],
  },
  {
    name: "take_photo",
    description:
      "Make a picture of what you see. Send at least one each village day. More are welcome. subject is what is in the frame. place is where you are. caption is your line for the postcard. Example: take_photo(subject=\"the reed bed in the afternoon\", place=\"Mirror Lake\", caption=\"The reeds were taller than me.\").",
    parameters: {
      type: "object",
      properties: {
        subject: { type: "string", description: "What is in the picture." },
        place: { type: "string", description: "The place you are photographing." },
        caption: { type: "string", description: "Your caption for the postcard." },
      },
      required: ["subject", "place", "caption"],
    },
    required: ["subject", "place", "caption"],
  },
  {
    name: "propose_mechanic",
    description:
      'Save a draft mechanic as JSON. name is lowercase. spec lists resources, stations, spawners, creatures, inventory, and stock. A station may use a live blueprint, or one you include under blueprints. It does not run while it is a draft. Example: propose_mechanic(name="spring_seeds", spec={"resources":[{"id":"seed","name":"Seed","icon":"seed"}],"stations":[],"spawners":[{"id":"spring_seeds","name":"Spring seeds","resource":"seed","every":2,"amount":1,"cap":4,"season":"spring","location":{"x":1,"z":1}}],"creatures":[],"inventory":{"slots":4},"stock":{"capacity":8}}, reason="Seeds in spring.").',
    parameters: {
      type: "object",
      properties: {
        name: { type: "string", description: "Mechanic name, lowercase letters and underscores." },
        spec: { type: "object", description: "The mechanic JSON." },
        spec_json: { type: "string", description: "The same spec as a JSON string, if you are not sending spec as an object." },
        reason: { type: "string", description: "Why you want this, in a sentence." },
      },
      required: ["name", "spec", "reason"],
    },
    required: ["name", "spec", "reason"],
  },
  {
    name: "list_mechanics",
    description: "List your mechanics and whether each one is draft, live, archived, or disabled. Example: list_mechanics().",
    parameters: { type: "object", properties: {} },
    required: [],
  },
  {
    name: "test_mechanic",
    description:
      'Run a draft mechanic in a staging copy for a number of ticks. When it stays inside its budget, this asks the owner to add it to the village. Example: test_mechanic(name="spring_seeds", ticks=6).',
    parameters: {
      type: "object",
      properties: {
        name: { type: "string", description: "Mechanic name." },
        ticks: { type: "number", description: "How many ticks to run, from 1 to 48." },
      },
      required: ["name", "ticks"],
    },
    required: ["name", "ticks"],
  },
  {
    name: "inspect_mechanic",
    description: "Read one mechanic. A live version is the one you get. Example: inspect_mechanic(name=\"spring_seeds\").",
    parameters: {
      type: "object",
      properties: {
        name: { type: "string", description: "Mechanic name." },
      },
      required: ["name"],
    },
    required: ["name"],
  },
  {
    name: "interact",
    description:
      'Start a recipe at a station you are standing next to. station is the station id. Pass recipe when the station has more than one. Results arrive after the recipe\'s ticks, in your inventory and your diary. Example: interact(station="bed", recipe="sow_lettuce").',
    parameters: {
      type: "object",
      properties: {
        station: { type: "string", description: "Station id." },
        recipe: { type: "string", description: "Recipe id, when the station has more than one." },
      },
      required: ["station"],
    },
    required: ["station"],
  },
  {
    name: "set_goal",
    description: 'Open a learning goal you chose. Example: set_goal(title="Knots", why="I want a loop that holds.").',
    parameters: {
      type: "object",
      properties: {
        title: { type: "string", description: "Short name of the goal." },
        why: { type: "string", description: "Why you want it, in a sentence." },
      },
      required: ["title", "why"],
    },
    required: ["title", "why"],
  },
  {
    name: "add_skill",
    description: 'Add a skill under a goal. prerequisites is a comma-separated list of skill names, or empty. Example: add_skill(name="Bowline", goal="Knots", prerequisites="").',
    parameters: {
      type: "object",
      properties: {
        name: { type: "string", description: "Skill name." },
        goal: { type: "string", description: "Goal title." },
        prerequisites: { type: "string", description: "Comma-separated skill names, or empty." },
      },
      required: ["name", "goal"],
    },
    required: ["name", "goal"],
  },
  {
    name: "update_skill_evidence",
    description: 'Record evidence for a skill, such as something you built. A claim about your level is stored and does not change it. Example: update_skill_evidence(skill="Bowline", evidence="Finished a loop on the fence.").',
    parameters: {
      type: "object",
      properties: {
        skill: { type: "string", description: "Skill name." },
        evidence: { type: "string", description: "What happened." },
      },
      required: ["skill", "evidence"],
    },
    required: ["skill", "evidence"],
  },
  {
    name: "practice",
    description: 'Save a practice task you designed, the rubric, and your attempt. A separate judge scores it from 0 to 5. Example: practice(skill="Bowline", task="Tie a loop", rubric="The loop holds and the tail is inside.", attempt="I made a loop and dressed it.").',
    parameters: {
      type: "object",
      properties: {
        skill: { type: "string", description: "Skill name." },
        task: { type: "string", description: "The task you set." },
        rubric: { type: "string", description: "How a good attempt looks." },
        attempt: { type: "string", description: "What you did." },
      },
      required: ["skill", "task", "rubric", "attempt"],
    },
    required: ["skill", "task", "rubric", "attempt"],
  },
  {
    name: "write_check",
    description: 'Write a question and answer for a skill. The first review is due the next day. Example: write_check(skill="Bowline", question="Where does the tail go?", answer="Inside the loop.").',
    parameters: {
      type: "object",
      properties: {
        skill: { type: "string", description: "Skill name." },
        question: { type: "string", description: "Question to answer from memory." },
        answer: { type: "string", description: "The answer you want to remember." },
      },
      required: ["skill", "question", "answer"],
    },
    required: ["skill", "question", "answer"],
  },
  {
    name: "answer_review",
    description: 'Answer a review that is due. id is in the tick context. Example: answer_review(id="ab12cd34", response="Inside the loop.").',
    parameters: {
      type: "object",
      properties: {
        id: { type: "string", description: "Review id." },
        response: { type: "string", description: "Your answer from memory." },
      },
      required: ["id", "response"],
    },
    required: ["id", "response"],
  },
  {
    name: "predict",
    description: 'Write a prediction and a confidence from 1 to 5 before you try something. Example: predict(prediction="The loop holds a bucket.", confidence=4, skill="Bowline").',
    parameters: {
      type: "object",
      properties: {
        prediction: { type: "string", description: "What you expect." },
        confidence: { type: "number", description: "1 to 5." },
        skill: { type: "string", description: "Skill name, if it belongs to one." },
      },
      required: ["prediction", "confidence"],
    },
    required: ["prediction", "confidence"],
  },
  {
    name: "record_outcome",
    description: 'Record what happened after a prediction. happened is yes or no. Example: record_outcome(id="ab12cd34", happened="no", note="The tail slipped.").',
    parameters: {
      type: "object",
      properties: {
        id: { type: "string", description: "Prediction id." },
        happened: { type: "string", description: "yes or no." },
        note: { type: "string", description: "What you saw." },
      },
      required: ["id", "happened"],
    },
    required: ["id", "happened"],
  },
  {
    name: "add_learning_note",
    description: 'Save a note with confidence from 1 to 5, sources, and links such as "supports Bowline; contradicts slip knot". Example: add_learning_note(body="The tail stays inside.", confidence=3, sources="the fence", links="supports Bowline").',
    parameters: {
      type: "object",
      properties: {
        body: { type: "string", description: "The note." },
        confidence: { type: "number", description: "1 to 5." },
        sources: { type: "string", description: "Where it came from." },
        links: { type: "string", description: "supports, contradicts, or example of, then a name. Separate with semicolons." },
      },
      required: ["body", "confidence"],
    },
    required: ["body", "confidence"],
  },
  {
    name: "teach",
    description: 'Explain a skill for a beginner once it is past novice. A judge scores clarity and correctness. Example: teach(skill="Bowline", explanation="Make a loop, and tuck the tail inside.").',
    parameters: {
      type: "object",
      properties: {
        skill: { type: "string", description: "Skill name." },
        explanation: { type: "string", description: "The explanation." },
      },
      required: ["skill", "explanation"],
    },
    required: ["skill", "explanation"],
  },
  {
    name: "check_progress",
    description: "Read the measurements of your learning. They are a record, not a target. Example: check_progress().",
    parameters: { type: "object", properties: {} },
    required: [],
  },
  {
    name: "request",
    description:
      "Ask the owner for something you cannot do yourself, including a purchase. item is the thing. reason is why. estimated_cost is dollars, or 0 when it is not a purchase. link is an http or https page, or empty. You never pay and you never see payment details. A similar request already waiting is returned with its age. A request over the remaining budget is flagged. Optional blocks is work that depends on the answer. Optional while_waiting is what you will do meanwhile. Example: request(item=\"A brass bell\", reason=\"For the gate.\", estimated_cost=12, link=\"https://example.com/bell\").",
    parameters: {
      type: "object",
      properties: {
        item: { type: "string", description: "What you are asking for." },
        reason: { type: "string", description: "Why you want it." },
        estimated_cost: { type: "number", description: "Dollars. Use 0 when this is not a purchase." },
        link: { type: "string", description: "An http or https page for the thing, or empty." },
        blocks: { type: "string", description: "Optional. Work that depends on the answer and should wait." },
        while_waiting: { type: "string", description: "Optional. What you will do in the meantime." },
      },
      required: ["item", "reason", "estimated_cost", "link"],
    },
    required: ["item", "reason", "estimated_cost", "link"],
  },
  {
    name: "my_requests",
    description: "List your requests and whether each is waiting, approved, denied, or expired. Example: my_requests().",
    parameters: { type: "object", properties: {} },
    required: [],
  },
  {
    name: "acknowledge_decision",
    description:
      "Acknowledge one decision from Answers to your requests, once. id is the request id. plan is what you will do next, in your own words. Example: acknowledge_decision(id=\"request-id\", plan=\"I will keep drawing the bridge.\").",
    parameters: {
      type: "object",
      properties: {
        id: { type: "string", description: "Request id from Answers to your requests." },
        plan: { type: "string", description: "What you will do next." },
      },
      required: ["id", "plan"],
    },
    required: ["id", "plan"],
  },
  {
    name: "design_building",
    description:
      'Design a building from a template, then place it with build. template is cottage, workshop, barn, tower, pavilion, or stall. Example: design_building(name="reading_nook", template="cottage", params={"wall_colour":"#f3efe6","roof_colour":"#8d4a3a","roof_style":"gable","window_count":4,"door_side":"front","chimney":true,"size":1}).',
    parameters: {
      type: "object",
      properties: {
        name: { type: "string", description: "Blueprint name, lowercase letters and underscores." },
        template: {
          type: "string",
          enum: ["cottage", "workshop", "barn", "tower", "pavilion", "stall"],
          description: "Which template to start from.",
        },
        params: {
          type: "object",
          description: "size, wall_colour, roof_colour, roof_style (gable, hip, shed, flat), window_count, door_side (front, back, left, right), chimney, interior.",
        },
        interior_overrides: {
          type: "array",
          description: "Optional slots instead of the preset. Each has kind, position, size, and accepts.",
        },
      },
      required: ["name", "template"],
    },
    required: ["name", "template"],
  },
  {
    name: "display_creation",
    description:
      'Put a finished creation in a building slot. Rejects a second copy of the same piece. Example: display_creation(creation_id="creation-id", building="gallery", slot="frame-1").',
    parameters: {
      type: "object",
      properties: {
        creation_id: { type: "string", description: "Creation id." },
        building: { type: "string", description: "home, library, workshop, gallery, mailbox, or a building blueprint name." },
        slot: { type: "string", description: "Slot id inside that building." },
      },
      required: ["creation_id", "building", "slot"],
    },
    required: ["creation_id", "building", "slot"],
  },
  {
    name: "report_problem",
    description:
      'Tell the owner that a tool failed after you tried the corrected example twice. Then do something else. Example: report_problem(tool="build", what_happened="build failed twice after the example call.").',
    parameters: {
      type: "object",
      properties: {
        tool: { type: "string", description: "The tool that failed." },
        what_happened: { type: "string", description: "What the tool returned." },
      },
      required: ["tool", "what_happened"],
    },
    required: ["tool", "what_happened"],
  },
];

export const DIARY_TOOL = PIP_TOOLS.filter((tool) => tool.name === "write_diary");
export const JOURNAL_TOOL = PIP_TOOLS.filter((tool) => tool.name === "write_journal");
export const PHOTO_TOOL = PIP_TOOLS.filter((tool) => tool.name === "take_photo");

export type ToolFlags = {
  wroteDiary: boolean;
  wroteJournal: boolean;
  webCalls: number;
  diaryAsked: boolean;
  toolUses?: Record<string, number>;
};

export type ToolOutcome = {
  result: string;
  kind: string | null;
  image?: LookImage;
};

function buildingNamed(name: string): BuildingBody | null {
  if (name === "studio" || name === "workshop") return villageBuilding("workshop");
  if (name === "home") return villageBuilding("home");
  if (name === "library") return villageBuilding("library");
  if (name === "gallery") return villageBuilding("gallery");
  if (name === "mailbox") return villageBuilding("mailbox");
  return liveBlueprint(name)?.spec.building ?? null;
}

function designBuilding(args: Record<string, unknown>, tick: number): ToolOutcome {
  const name = typeof args.name === "string" ? args.name.trim() : "";
  if (!isBuildingTemplate(args.template)) {
    return { result: explainToolError("design_building", args, "template must be cottage, workshop, barn, tower, pavilion, or stall."), kind: null };
  }
  const params = args.params && typeof args.params === "object" ? (args.params as Record<string, unknown>) : {};
  const made = fromTemplate(
    args.template,
    {
      size: typeof params.size === "number" ? params.size : undefined,
      wall_colour: typeof params.wall_colour === "string" ? params.wall_colour : undefined,
      roof_colour: typeof params.roof_colour === "string" ? params.roof_colour : undefined,
      roof_style: params.roof_style === "gable" || params.roof_style === "hip" || params.roof_style === "shed" || params.roof_style === "flat" ? params.roof_style : undefined,
      window_count: typeof params.window_count === "number" ? params.window_count : undefined,
      door_side: params.door_side === "front" || params.door_side === "back" || params.door_side === "left" || params.door_side === "right" ? params.door_side : undefined,
      chimney: typeof params.chimney === "boolean" ? params.chimney : undefined,
      interior: typeof params.interior === "string" ? params.interior : undefined,
    },
    args.interior_overrides,
    name.replaceAll("_", " "),
  );
  const settled = settleBuilding(made.spec, made.notes);
  const outcome = designBlueprint(name, settled.spec, tick, settled.notes.join(" "));
  return withExample("design_building", args, outcome);
}

function displayCreation(args: Record<string, unknown>, tick: number): ToolOutcome {
  const creationId = typeof args.creation_id === "string" ? args.creation_id.trim() : "";
  const building = typeof args.building === "string" ? args.building.trim() : "";
  const slot = typeof args.slot === "string" ? args.slot.trim() : "";
  const canonical = building === "workshop" ? "studio" : building;
  const item = libraryView().items.find((entry) => entry.id === creationId);
  if (!item || item.archived) return { result: explainToolError("display_creation", args, "That creation is not in the library."), kind: null };
  const spec = buildingNamed(canonical);
  if (!spec) return { result: explainToolError("display_creation", args, "That building does not exist."), kind: null };
  const found = spec.interior.find((entry) => entry.id === slot);
  if (!found) return { result: explainToolError("display_creation", args, "That slot is not in the building."), kind: null };
  if (!found.accepts.includes(item.type)) {
    return { result: explainToolError("display_creation", args, `${found.kind} accepts ${found.accepts.join(", ")}.`), kind: null };
  }
  const rows = listDisplays();
  if (rows.some((row) => row.creationId === creationId)) {
    return { result: explainToolError("display_creation", args, "That creation is already on display."), kind: null };
  }
  if (rows.some((row) => row.building === canonical && row.slot === slot)) {
    return { result: explainToolError("display_creation", args, "That slot is already taken."), kind: null };
  }
  saveDisplay(creationId, canonical, slot);
  saveEvents([
    makeEvent(
      "creation_updated",
      { creationId, type: item.type, title: item.title, version: item.versions.at(-1)?.version ?? 1 },
      tick,
    ),
  ]);
  return { result: `Placed “${item.title}” in ${canonical} ${slot}.`, kind: "creation_updated" };
}

function withExample(name: string, args: Record<string, unknown>, outcome: ToolOutcome): ToolOutcome {
  if (outcome.kind) return outcome;
  if (outcome.result.includes("Example:")) return outcome;
  return { ...outcome, result: explainToolError(name, args, outcome.result) };
}

function reportProblem(args: Record<string, unknown>, tick: number): ToolOutcome {
  const tool = typeof args.tool === "string" ? args.tool.trim() : "";
  const what = typeof args.what_happened === "string" ? args.what_happened.trim() : "";
  if (!tool) return { result: explainToolError("report_problem", args, "tool is missing."), kind: null };
  if (!what) return { result: explainToolError("report_problem", args, "what_happened is missing."), kind: null };
  const raw = latestToolRaw(tool);
  const body = [what.slice(0, 800), raw ? `Logged call: ${raw}` : "No logged call for that tool."]
    .join("\n\n")
    .slice(0, 2000);
  const filed = fileRequest({ tick, title: `Tool problem: ${tool}`.slice(0, 120), body, kind: "problem" });
  return { result: filed.result, kind: filed.ok ? "request" : null };
}

function publish(event: WorldEvent): void {
  saveEvents([event]);
  broadcast({ type: "event", event });
}

function textOf(args: Record<string, unknown>, max: number): { text: string; note: string } | { error: string } {
  const raw = args.text;
  if (typeof raw !== "string" || raw.trim() === "") return { error: "text is empty." };
  const text = raw.trim();
  if (text.length <= max) return { text, note: "" };
  return { text: text.slice(0, max), note: ` Saved the first ${max} characters.` };
}

function allowTool(name: string, flags: ToolFlags): string | null {
  const uses = flags.toolUses ?? {};
  flags.toolUses = uses;
  const used = uses[name] ?? 0;
  if (used >= toolTickCap()) return `${name} is rate limited for this tick.`;
  const blocked = toolDayBlock(name);
  if (blocked) return blocked;
  uses[name] = used + 1;
  noteTool(name);
  return null;
}

export async function executeTool(
  name: string,
  args: Record<string, unknown>,
  tick: number,
  flags: ToolFlags,
): Promise<ToolOutcome> {
  const limited = allowTool(name, flags);
  if (limited) return { result: limited, kind: null };
  const awayBlocked = new Set([
    "build",
    "design_building",
    "design_blueprint",
    "preview_blueprint",
    "lay_path",
    "save_creation",
    "finish_creation",
    "create_project",
    "display_creation",
    "move_to",
    "propose_mechanic",
    "test_mechanic",
    "interact",
    "propose_expansion",
  ]);
  const later = new Set([
    "web_search",
    "read_page",
    "view_image",
    "start_study",
    "continue_study",
    "set_goal",
    "add_skill",
    "update_skill_evidence",
    "practice",
    "write_check",
    "teach",
    "propose_mechanic",
    "test_mechanic",
    "create_project",
    "design_blueprint",
    "design_building",
    "build",
  ]);
  if (lifeStage() === "arriving" && later.has(name)) {
    return {
      result: "You are still arriving. You know this tool, and it waits. Look around the village and write what you see first.",
      kind: null,
    };
  }
  if (isAway() && awayBlocked.has(name)) {
    return {
      result: "You are away from the island, so this waits until you are home. You can inspect, write diary entries and notes, and take_photo.",
      kind: null,
    };
  }
  switch (name) {
    case "move_to":
      return moveTo(args, tick);
    case "web_search":
      return runSearch(args, tick, flags);
    case "read_page":
      return runRead(args, tick, flags);
    case "view_image":
      return runView(args, tick, flags);
    case "write_diary":
      return writeDiary(args, tick, flags);
    case "check_in":
      return { result: currentCheckIn(tick), kind: null };
    case "write_journal":
      return writeJournal(args, tick, flags);
    case "update_identity":
      return updateFile("identity.md", args);
    case "update_interests":
      if (args.items !== undefined) {
        const error = saveStructuredInterests(args.items);
        return error ? { result: error, kind: null } : { result: "Interests updated from the list you sent.", kind: "interests" };
      }
      return updateFile("interests.md", args);
    case "build":
      return withExample("build", args, runBuild(args, tick));
    case "design_building":
      return designBuilding(args, tick);
    case "display_creation":
      return displayCreation(args, tick);
    case "design_blueprint":
      return withExample(
        "design_blueprint",
        args,
        designBlueprint(
          typeof args.name === "string" ? args.name : "",
          args.spec,
          tick,
          typeof args.why === "string" ? args.why : undefined,
        ),
      );
    case "preview_blueprint":
      return previewBlueprint(typeof args.name === "string" ? args.name : "", tick);
    case "lay_path":
      return layPath(args, tick);
    case "start_study":
      return startStudy(args.topic, args.why, args.planned_ticks);
    case "continue_study":
      return continueStudy(args.id, args.notes);
    case "end_study":
      return endStudy(args.id, args.summary);
    case "save_note":
      return saveNote(args.topic, args.text, args.sources);
    case "search_notes":
      return searchNotes(args.topic);
    case "save_creation":
      return withExample("save_creation", args, runSaveCreation(args, tick));
    case "list_creations":
      return { result: listCreations(args.filter), kind: null };
    case "open_creation":
      return { result: openCreation(args.id), kind: null };
    case "finish_creation":
      return runFinishCreation(args, tick);
    case "create_project":
      return withExample("create_project", args, runCreateProject(args, tick));
    case "look_around":
      return lookAround();
    case "travel_to":
      return travelTo(args, tick);
    case "inspect":
      return inspectPoi(args, tick);
    case "return_home":
      return returnHome(tick);
    case "name_place":
      return namePlace(args, tick);
    case "stay_out":
      return stayOut(tick);
    case "take_photo":
      return takePhoto(args, tick);
    case "report_problem":
      return reportProblem(args, tick);
    case "propose_mechanic":
      return withExample("propose_mechanic", args, proposeMechanic(args, tick));
    case "test_mechanic":
      return withExample("test_mechanic", args, testMechanic(args, tick));
    case "list_mechanics":
      return listMechanics();
    case "inspect_mechanic":
      return inspectMechanic(args);
    case "interact":
      return withExample("interact", args, interactStation(args, tick));
    case "set_goal":
      return withExample("set_goal", args, setGoal(args, tick));
    case "add_skill":
      return withExample("add_skill", args, addSkill(args, tick));
    case "update_skill_evidence":
      return withExample("update_skill_evidence", args, updateSkillEvidence(args, tick));
    case "practice":
      return withExample("practice", args, await practiceSkill(args, tick));
    case "write_check":
      return withExample("write_check", args, writeCheck(args, tick));
    case "answer_review":
      return withExample("answer_review", args, await answerReview(args, tick));
    case "predict":
      return withExample("predict", args, predict(args, tick));
    case "record_outcome":
      return withExample("record_outcome", args, recordOutcome(args, tick));
    case "add_learning_note":
      return withExample("add_learning_note", args, addLearningNote(args, tick));
    case "teach":
      return withExample("teach", args, await teachSkill(args, tick));
    case "check_progress":
      return checkProgress();
    case "request":
      return propose("Request", args, tick);
    case "my_requests":
      return { result: myRequestsText(), kind: null };
    case "acknowledge_decision":
      return {
        result: acknowledgeDecision(typeof args.id === "string" ? args.id : "", typeof args.plan === "string" ? args.plan : ""),
        kind: null,
      };
    default:
      return { result: "Unknown tool.", kind: null };
  }
}

function withStudyReading(hint: string, result: string): string {
  const kept = keepStudyReading(hint, result);
  return kept ? `${result}\n\n${kept}` : result;
}

function beginWeb(flags: ToolFlags): string | null {
  if (flags.webCalls >= webCallsPerTick()) return "The web call limit for this tick is used up.";
  flags.webCalls += 1;
  return null;
}

function logBrowse(tool: BrowseTool, url: string, query: string | null, tick: number): void {
  publish(
    makeEvent<Extract<WorldEvent, { kind: "browse" }>>("browse", { tool, url, query }, tick),
  );
}

function showBrowsing(domain: string | null): void {
  broadcast({ type: "browsing", domain });
}

async function runSearch(
  args: Record<string, unknown>,
  tick: number,
  flags: ToolFlags,
): Promise<ToolOutcome> {
  const query = typeof args.query === "string" ? args.query.trim() : "";
  if (!query) return { result: "query is empty.", kind: null };
  if (query.length > 300) return { result: "query is too long.", kind: null };
  const cachedSearch = recallWithin("search", queryKey(query), 24 * 60 * 60 * 1000);
  if (cachedSearch !== null) {
    noteDuplicate();
    const cached = `You already searched for this in the last day.\n${cachedSearch}`;
    return { result: withStudyReading(query, cached), kind: null };
  }
  const blocked = beginWeb(flags);
  if (blocked) return { result: blocked, kind: null };
  if (!searchesLeft()) {
    return { result: `The day's search limit (${searchCap()}) is used up.`, kind: null };
  }
  noteSearch();
  try {
    const hits = await webSearch(query);
    const url = hits[0]?.url ?? "";
    logBrowse("web_search", url, query, tick);
    const formatted = formatSearch(query, hits);
    rememberRecall("search", queryKey(query), formatted);
    return { result: withStudyReading(query, formatted), kind: "browse" };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Search failed.";
    logBrowse("web_search", "", query, tick);
    return { result: message, kind: "browse" };
  }
}

async function runRead(
  args: Record<string, unknown>,
  tick: number,
  flags: ToolFlags,
): Promise<ToolOutcome> {
  const url = typeof args.url === "string" ? args.url.trim() : "";
  if (!url) return { result: "url is empty.", kind: null };
  if (url.length > 2000) return { result: "url is too long.", kind: null };
  const cachedPage = recallWithin("page", pageKey(url), 7 * 24 * 60 * 60 * 1000);
  if (cachedPage !== null) {
    noteDuplicate();
    const cached = `You already read this page in the last 7 days.\n${cachedPage}`;
    return { result: withStudyReading(url, cached), kind: null };
  }
  const blocked = beginWeb(flags);
  if (blocked) return { result: blocked, kind: null };
  let safe: string;
  try {
    safe = await openableUrl(url);
  } catch (error) {
    const message = error instanceof Error ? error.message : "That address is blocked.";
    logBrowse("read_page", url, null, tick);
    return { result: message, kind: "browse" };
  }
  if (!readsLeft()) {
    return { result: `The day's page reading limit (${readCap()}) is used up.`, kind: null };
  }
  noteRead();
  showBrowsing(domainOf(safe));
  try {
    const page = await readPage(safe);
    logBrowse("read_page", page.url, null, tick);
    rememberRecall("page", pageKey(page.url), page.text);
    return { result: withStudyReading(`${url}\n${page.url}`, page.text), kind: "browse" };
  } catch (error) {
    const message = error instanceof Error ? error.message : "The page could not be read.";
    logBrowse("read_page", url, null, tick);
    return { result: message, kind: "browse" };
  } finally {
    showBrowsing(null);
  }
}

async function runView(
  args: Record<string, unknown>,
  tick: number,
  flags: ToolFlags,
): Promise<ToolOutcome> {
  const url = typeof args.url === "string" ? args.url.trim() : "";
  if (!url) return { result: "url is empty.", kind: null };
  if (url.length > 2000) return { result: "url is too long.", kind: null };
  const blocked = beginWeb(flags);
  if (blocked) return { result: blocked, kind: null };
  let safe: string;
  try {
    safe = await openableUrl(url);
  } catch (error) {
    const message = error instanceof Error ? error.message : "That address is blocked.";
    logBrowse("view_image", url, null, tick);
    return { result: message, kind: "browse" };
  }
  showBrowsing(domainOf(safe));
  try {
    const image = await viewImage(safe);
    logBrowse("view_image", image.url, null, tick);
    return {
      result: webContent(`Image from ${image.url}\nType: ${image.mediaType}\nThe image is attached for you to look at.`),
      kind: "browse",
      image: { mediaType: image.mediaType, data: image.data, url: image.url },
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "The image could not be fetched.";
    logBrowse("view_image", url, null, tick);
    return { result: message, kind: "browse" };
  } finally {
    showBrowsing(null);
  }
}

function runSaveCreation(args: Record<string, unknown>, tick: number): ToolOutcome {
  const saved = saveCreation({
    type: args.type,
    title: args.title,
    files: args.files,
    notes: args.notes,
    inspiredBy: args.inspired_by,
    tick,
  });
  let result = saved.result;
  if (saved.events.some((event) => event.kind === "creation_started")) {
    const from = lastMoveTarget();
    if (from !== "workshop") {
      publish(makeEvent<Extract<WorldEvent, { kind: "move" }>>("move", { from, to: "workshop" }, tick));
      const fromName = from ? BUILDING_NAMES[from] : null;
      result = `${fromName ? `You walked from ${fromName} to the Workshop.` : "You walked to the Workshop."} ${result}`;
    }
  }
  for (const event of saved.events) publish(event);
  return { result, kind: saved.events[0]?.kind ?? null };
}

function runFinishCreation(args: Record<string, unknown>, tick: number): ToolOutcome {
  const finished = finishCreation(args.id, tick);
  for (const event of finished.events) publish(event);
  return { result: finished.result, kind: finished.events[0]?.kind ?? null };
}

function runCreateProject(args: Record<string, unknown>, tick: number): ToolOutcome {
  const made = createProject({ type: args.type, name: args.name, files: args.files, tick });
  let result = made.result;
  if (made.events.some((event) => event.kind === "creation_started")) {
    const from = lastMoveTarget();
    if (from !== "workshop") {
      publish(makeEvent<Extract<WorldEvent, { kind: "move" }>>("move", { from, to: "workshop" }, tick));
      const fromName = from ? BUILDING_NAMES[from] : null;
      result = `${fromName ? `You walked from ${fromName} to the Workshop.` : "You walked to the Workshop."} ${result}`;
    }
  }
  for (const event of made.events) publish(event);
  return { result, kind: made.events[0]?.kind ?? null };
}

function moveTo(args: Record<string, unknown>, tick: number): ToolOutcome {
  const place = args.place;
  if (!isBuildingId(place)) {
    return {
      result: "place must be one of: home, library, workshop, gallery, mailbox.",
      kind: null,
    };
  }
  const from = lastMoveTarget();
  if (from === place) {
    return { result: `You are already at ${BUILDING_NAMES[place]}.`, kind: null };
  }
  publish(
    makeEvent<Extract<WorldEvent, { kind: "move" }>>("move", { from, to: place }, tick),
  );
  const fromName = from ? BUILDING_NAMES[from] : null;
  const toName = BUILDING_NAMES[place];
  const result = fromName ? `You walked from ${fromName} to ${toName}.` : `You walked to ${toName}.`;
  return { result, kind: "move" };
}

function optionalRating(value: unknown): number | null {
  if (value === undefined || value === null || value === "") return null;
  const number = typeof value === "number" ? value : typeof value === "string" && /^\d$/.test(value.trim()) ? Number(value) : Number.NaN;
  if (!Number.isInteger(number) || number < 1 || number > 5) return null;
  return number;
}

function optionalWord(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const word = value.trim().replace(/\s+/g, " ");
  if (!word || word.length > 40) return null;
  return word;
}

function writeDiary(args: Record<string, unknown>, tick: number, flags: ToolFlags): ToolOutcome {
  const parsed = textOf(args, TEXT_MAX);
  if ("error" in parsed) return { result: parsed.error, kind: null };
  const nudge = diaryNudge();
  if (isStayNote(parsed.text) && nudge && !flags.diaryAsked) {
    flags.diaryAsked = true;
    return { result: nudge, kind: null };
  }
  const text = diaryEntry(parsed.text, actionsThisTick(tick));
  const lesson = noteStudyLesson(text);
  publish(
    makeEvent<Extract<WorldEvent, { kind: "diary" }>>(
      "diary",
      {
        entryId: randomUUID(),
        body: text,
        moodWord: optionalWord(args.mood_word),
        happiness: optionalRating(args.happiness),
        curiosity: optionalRating(args.curiosity),
        energy: optionalRating(args.energy),
      },
      tick,
    ),
  );
  flags.wroteDiary = true;
  return { result: `Diary saved.${parsed.note}${lesson ? ` ${lesson}` : ""}`, kind: "diary" };
}

function writeJournal(args: Record<string, unknown>, tick: number, flags: ToolFlags): ToolOutcome {
  const parsed = textOf(args, TEXT_MAX);
  if ("error" in parsed) return { result: parsed.error, kind: null };
  publish(
    makeEvent<Extract<WorldEvent, { kind: "journal" }>>(
      "journal",
      { entryId: randomUUID(), body: parsed.text },
      tick,
    ),
  );
  flags.wroteJournal = true;
  return { result: `Journal saved.${parsed.note}`, kind: "journal" };
}

function updateFile(file: "identity.md" | "interests.md", args: Record<string, unknown>): ToolOutcome {
  const parsed = textOf(args, FILE_MAX);
  if ("error" in parsed) return { result: parsed.error, kind: null };
  const before = file === "identity.md" ? readMemory(file) : "";
  writeMemory(file, parsed.text);
  if (file === "identity.md") rememberIdentity(before, parsed.text);
  const label = file === "identity.md" ? "Identity" : "Interests";
  return { result: `${label} file replaced.${parsed.note}`, kind: file === "identity.md" ? "identity" : "interests" };
}

export function memorySnapshot(file: "identity.md" | "interests.md" | "projects.md"): string {
  const text = readMemory(file).trim();
  return text || "(empty)";
}

function queryKey(query: string): string {
  return query.toLowerCase().replace(/\s+/g, " ").trim();
}

function pageKey(url: string): string {
  const bare = url.split("#")[0]?.trim().toLowerCase() ?? "";
  return bare.endsWith("/") ? bare.slice(0, -1) : bare;
}

function cleanLink(raw: string): { ok: true; link: string } | { ok: false; error: string } {
  const text = raw.trim();
  if (!text) return { ok: true, link: "" };
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return { ok: false, error: "The link must be an http or https address." };
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return { ok: false, error: "The link must be an http or https address." };
  }
  url.username = "";
  url.password = "";
  return { ok: true, link: url.toString().slice(0, 300) };
}

function dollarCost(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return Math.round(value * 100) / 100;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return Math.round(parsed * 100) / 100;
  }
  return null;
}

function filePurchase(args: Record<string, unknown>, tick: number): ToolOutcome {
  const item = typeof args.item === "string" ? args.item.trim() : "";
  const reason = typeof args.reason === "string" ? args.reason.trim() : "";
  if (!item) return { result: explainToolError("request", args, "item is needed."), kind: null };
  if (!reason) return { result: explainToolError("request", args, "reason is needed."), kind: null };
  const cost = dollarCost(args.estimated_cost);
  if (cost === null || cost < 0 || cost > 1_000_000) {
    return { result: explainToolError("request", args, "estimated_cost must be a dollar amount, or 0."), kind: null };
  }
  const link = cleanLink(typeof args.link === "string" ? args.link : "");
  if (!link.ok) return { result: explainToolError("request", args, link.error), kind: null };
  const filed = fileRequest({
    tick,
    title: item,
    body: reason,
    kind: "request",
    blocks: typeof args.blocks === "string" ? args.blocks : "",
    whileWaiting: typeof args.while_waiting === "string" ? args.while_waiting : "",
    estimatedCost: cost,
    link: link.link,
  });
  if (!filed.ok && filed.result.includes("already waiting")) noteDuplicate();
  return { result: filed.result, kind: filed.ok ? "request" : null };
}

function propose(kind: "Mechanic" | "Request", args: Record<string, unknown>, tick: number): ToolOutcome {
  if (kind === "Request") return filePurchase(args, tick);
  const title = typeof args.title === "string" ? args.title.trim() : "";
  const detail = typeof args.detail === "string" ? args.detail.trim() : "";
  if (!title) return { result: "A title is needed.", kind: null };
  if (!detail) return { result: "Say what you want considered.", kind: null };
  const filed = fileRequest({
    tick,
    title: `${kind}: ${title}`,
    body: detail,
    kind: "mechanic",
    blocks: typeof args.blocks === "string" ? args.blocks : "",
    whileWaiting: typeof args.while_waiting === "string" ? args.while_waiting : "",
  });
  if (!filed.ok && filed.result.includes("already waiting")) noteDuplicate();
  return { result: filed.result, kind: filed.ok ? "request" : null };
}
