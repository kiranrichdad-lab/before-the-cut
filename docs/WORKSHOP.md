# Let someone else set the workshop rules

A school needs twelve art panels. North Mill has two jobs to protect. Only the workshop knows whether those pieces can turn through 90°. A separate person can supply the rule and check the school's answer without a shared account.

The names North Mill and East Studio are two agreed roles in a simulation. The samples in this repository are maintained by one publisher. A file or a second web origin cannot prove that an independent workshop participated.

## Try the two-person exchange

Build with `node tools/build.mjs` from the project root. Give the workshop **preview/Workshop-Exchange.html** and the school **preview/Before-the-Cut.html**. Each works locally in a modern browser. They need no installation or account. You can also use the two HTML pages from a matching hosted build. Do not give a workshop access to the school’s account, model key or repository.

1. **Workshop.** Choose North Mill. Keep revision 2 and the example dimensions. Clear **Allow both pieces to turn 90°**. The preview should change from six panels to three. Choose **Download mill.network.json**. Pass that file to the school through an agreed channel.
2. **School.** Start from Reset. Open **Workshops** and choose North Mill. Expand **Review a workshop file** and open the operator’s JSON. Check the dimensions, limits and revision. The proposed change shows 12 to 9, with 15 cuts. The visible plan remains at 12 until you select **Apply revision**.
3. **School.** Inspect the offer and Activity. The mill keeps its two pieces in their original orientation. The studio may still turn its pieces. The school is three short. Choose **Save plan** and **Download JSON**. Return this file to the workshop.
4. **Workshop.** Keep the current draft open, or use **Reopen a saved revision** to load the exact network you supplied. Under **Check the school’s returned plan** open the school's JSON. Look for three panels assigned to the mill, six cuts including the existing pieces and a combined total of nine.
5. **Workshop.** Change your revision to 3 and select the same returned plan again. The old plan must fail. A revision change alone invalidates the previous offer. To try different terms, issue a new network and have the school approve it.

On the school side, imported values are locked. The preview describes the state with the local test switches reset. Reset restores the bundled sample and clears imported revisions. Connecting to published networks replaces local imports. Revisions are compared within the current session. A fresh session has no memory of earlier files.

## What crosses the boundary

- The school copies validated stock and policy fields into its own trusted graph. It ignores instructions, model settings and extra capabilities from the imported file. This is a local profile for the two named roles.
- The return file includes the school request, geometry and stock from **all included workshops**, offers, assignments, cut sequences, exclusions, activity and any counteroffer. Share synthetic examples only. Avoid competitor, customer or student information.
- The operator recomputes the offers, assignments and cut sequences against its own current draft. The other workshop is reconstructed from the returned data and is self-reported. The result verifies consistency. No signatures or independent identity checks are supplied. Confirm the sender and version separately.
- The editor has no network client. Its content policy disables connections and pins its inline application script. Choosing a download saves a file locally. No file is posted to a server. This example does not reserve stock, calculate a machine toolpath or certify real cutting safety.

## Optional hosting by an independent publisher

A willing operator with an existing free HTTPS site can publish three synthetic, read-only JSON files. Publication is optional. Obtain permission from the publisher first. For a North Mill role use these paths, relative to that publisher’s project root.

| File | Function |
| --- | --- |
| `peers/mill/agent-manifest.json` | Declares the mill entry point and read-only offer tool |
| `peers/mill/mill.network.json` | Holds the operator’s chosen terms and agent graph |
| `peers/mill/links.json` | Contains the role's empty outbound link map |

The operator gets the first and third files under **Files for optional independent hosting**. For East Studio use `studio` in place of `mill`. All three files must be public, served directly as JSON, and allow cross-origin reads from the school. Upload no secrets. Keep role and revision consistent. The editor exports one compatible profile, not a complete agentic site.

The school publisher must review the independent location, network and instructions before enabling it. Only use trusted operators. Hosted definitions can supply model instructions to compatible clients. In contrast, data imported through **Review a workshop file** cannot replace model instructions. Example commands below use reserved, non-serving example addresses. Replace these with the actual approved project roots without the `/peers` suffix.

~~~sh
SITE_URL=https://school.example/project \
MILL_URL=https://maker.example/networks \
STUDIO_URL=https://studio.example/public \
node tools/build.mjs
~~~

Inspect the generated school links, coordinator capabilities, origin allowlist and content policy in **dist/**. Deploy that directory to the school’s reviewed origin. The separate Pages packaging script is specific to the two project-owned demo hosts. It does not enable third parties automatically. Run conformance again before releasing any changed destinations.

In the browser choose **Connect workshops**, review the exact destinations and select only the intended operator. No contact is made with a declined peer. Files are retrieved with credentials omitted, redirects rejected and a 128 KiB limit. The school executes supported tools locally. The publisher receives requests for public files, not a purchase order.

## Reproduce the evidence

~~~sh
node tools/build.mjs
node --test tests/*.test.mjs
CUT_REQUIRE_HTTP=1 node --test tests/interop.test.mjs
node tests/browser.mjs
~~~

Use the [browser prerequisites](BROWSER-TESTS.md) for the last command. The HTTP case binds three ephemeral loopback servers and tests 17 real reads, refusals before contact, redirects, changing limits and stale approvals. A restricted workstation may skip the socket case outside CI. The strict command and CI require the server test. The [browser test](../tests/browser.mjs) uses two isolated Chrome contexts at desktop and narrow widths, transferring actual downloaded bytes. These remain controlled simulations. They establish no actual material savings or independent adoption.

