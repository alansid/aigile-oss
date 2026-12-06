import assert from "node:assert/strict";
import { startKit, until } from "./browser-kit.js";
const kit = await startKit("rp3b-605-" + process.env.AIGILE_WEB_DIR);
try {
  const owner = await kit.deviceJoin("Lead", "flow-lead"),
    member = await kit.deviceJoin("Reviewer", "flow-reviewer");
  const call = async (p, path, method, body) => {
    const r = await kit.call(p.token, path, method, body);
    assert.ok(r.status < 300, JSON.stringify(r.body));
    return r.body;
  };
  const project = (await call(owner, "/api/projects")).items[0],
    P = encodeURIComponent(project.id);
  await call(
    owner,
    "/api/participants/" + member.participant.participantId + "/projects",
    "PUT",
    { projects: [project.id] },
  );
  const wf = "/api/projects/" + P + "/workflow";
  const make = (id, name, dependsOn, extra = {}) => ({
    id,
    name,
    dependsOn,
    action: "custom",
    scope: "card",
    version: 2,
    skipWhen: "never",
    assignee: { kind: "person", id: member.participant.participantId },
    approval: {
      required: false,
      count: 1,
      allowAuthor: false,
      eligibleIds: [],
    },
    ...extra,
  });
  await call(owner, "/api/projects/" + P + "/flow-v2", "PUT", { on: true });
  const ai = await call(owner, "/api/my-ais", "POST", {
    name: "UX",
    projects: [project.id],
    roleKey: "UX",
    role: "UX",
    duties: "x",
    style: "x",
    autonomy: "x",
    mustConfirm: "x",
    handoff: "x",
  });
  const base = await call(owner, wf);
  const set = (steps) =>
    call(owner, wf, "PUT", {
      mode: "configured",
      baseRevision: base.revision,
      repositories: [],
      flows: [
        {
          id: "flow",
          name: "Workflow",
          isDefault: true,
          emergency: false,
          cardTypes: [],
          steps,
        },
      ],
    });
  let wfResult = await set([
    make("role", "Design", [], {
      text: { lines: [{ id: "owner", text: "@UX \u505a" }] },
    }),
    make("picked", "Explicit person", ["role"], {
      text: {
        lines: [
          {
            id: "owner",
            text: "@UX \u505a",
            refs: [{ label: "@UX", kind: "person", id: ai.participantId }],
          },
        ],
      },
    }),
  ]);
  assert.deepEqual(
    wfResult.flows[0].steps.map((x) => x.assignee),
    [
      { kind: "role", id: "UX" },
      { kind: "person", id: ai.participantId },
    ],
  );
  console.log(
    "PLAT-577: same-name role and selected person save independently",
  );
  const { js, login } = await kit.browser(1280, 850);
  const wait = (e, l) => until(() => js(e), 10000, l);
  const legacy = process.env.AIGILE_WEB_DIR === "public";
  if (!legacy) {
    await login(
      owner.token,
      "/p/" + (project.slug || project.id) + "/settings/workflow",
    );
    await wait(
      '!!document.querySelector("[data-settings-edit-workflow]")',
      "workflow editor entry",
    );
    await js(
      'document.querySelector("[data-settings-edit-workflow]").click();true',
    );
    await wait(
      '!!document.querySelector("[data-workflow-save]")',
      "workflow editor save",
    );
    await js('document.querySelector("[data-workflow-save]").click();true');
    await until(
      async () => (await call(owner, wf)).revision > wfResult.revision,
      10000,
      "React workflow save",
    );
    assert.deepEqual(
      (await call(owner, wf)).flows[0].steps.map((x) => x.assignee),
      [
        { kind: "role", id: "UX" },
        { kind: "person", id: ai.participantId },
      ],
    );
  }
  const rev = (await call(owner, wf)).revision;
  await call(owner, wf, "PUT", {
    mode: "configured",
    baseRevision: rev,
    repositories: [],
    flows: [
      {
        id: "flow",
        name: "Workflow",
        isDefault: true,
        emergency: false,
        cardTypes: [],
        steps: [
          make("review", "Manual review", []),
          make("deliver", "Submit design", ["review"], {
            conditions: {
              pass: [
                {
                  id: "deliverable",
                  type: "check",
                  items: [
                    { key: "written", ref: "written:1", label: "Design file" },
                  ],
                  onMissing: "block",
                },
              ],
            },
          }),
          make("check", "Review design", ["deliver"]),
        ],
      },
    ],
  });
  const card = await call(owner, "/api/cards", "POST", {
    project: project.id,
    title: "Design fixture",
    type: "\u5de5\u4f5c",
    ownerId: owner.participant.participantId,
    status: "\u9032\u884c\u4e2d",
    requestId: "r605",
  });
  const path = "/api/cards/" + card.cardId;
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+XbSgAAAAASUVORK5CYII=",
    "base64",
  );
  const up = await fetch(
    kit.BASE + "/api/projects/" + P + "/docs?name=design.png&declared=true",
    {
      method: "POST",
      headers: { Authorization: "Bearer " + owner.token },
      body: png,
    },
  );
  assert.ok(up.ok, await up.clone().text());
  const doc = (await up.json()).doc;
  await login(
    member.token,
    "/p/" + (project.slug || project.id) + "/work#card/" + card.cardId,
  );
  const done =
    '[...document.querySelectorAll("#card-drawer button")].find(b=>b.textContent.trim()==="\u6a19\u5b8c\u6210"&&!b.disabled)';
  await wait("!!(" + done + ")", "manual completion button");
  await js("(" + done + ").click();true");
  await until(
    async () =>
      (await call(member, path)).workflow.steps.find(
        (x) => x.stepId === "deliver",
      ).status === "ready",
    10000,
    "manual step advanced",
  );
  console.log("PLAT-605: non-owner human completed a step without conditions");
  const report = legacy
    ? 'document.querySelector("[data-act=flow-v2-report][data-step=deliver]")'
    : '[...document.querySelectorAll("#card-drawer button")].find(b=>b.textContent.includes("Design file"))';
  await wait("!!(" + report + ")", "report button");
  await js("(" + report + ").click();true");
  const file =
    '[...document.querySelectorAll("[role=dialog] label")].find(l=>l.textContent.includes("design.png"))?.querySelector("input[type=checkbox]")';
  await wait("!!(" + file + ")", "project document choice");
  await js("(" + file + ").click();true");
  if (legacy) {
    await js(
      'document.querySelector("#flow-v2-form input[name=f0]").value="Fixture image";document.querySelector("#flow-v2-form").requestSubmit();true',
    );
  } else
    await js(
      'document.querySelector("#flow-report-form").requestSubmit();true',
    );
  await until(
    async () =>
      (await call(member, path)).workflow.steps
        .find((x) => x.stepId === "deliver")
        .conditions[0].reported.some((r) =>
          r.docs?.some((d) => d.docId === doc.docId),
        ),
    10000,
    "document stored on report",
  );
  await wait("!!(" + done + ")", "finish delivery");
  await js("(" + done + ").click();true");
  await until(
    async () =>
      (await call(member, path)).workflow.steps.find(
        (x) => x.stepId === "check",
      ).status === "ready",
    10000,
    "next step",
  );
  await wait(
    '!!document.querySelector("#card-drawer .flow-prev-docs img")?.naturalWidth',
    "next step thumbnail",
  );
  if (!legacy) {
    await js(
      'document.querySelector("#card-drawer .flow-prev-docs button").click();true',
    );
    await wait(
      '[...document.querySelectorAll("[role=dialog] img")].some(img=>img.alt==="design.png"&&img.naturalWidth>0)',
      "full preview image",
    );
  }
  console.log("PLAT-605: attached project image shows at next step");
} finally {
  await kit.stop();
}
