# How to verify a workshop consultation

[Live browser test and transcript](https://github.com/kiranrichdad-lab/before-the-cut/actions/runs/52079119244) · [Browser test](../tests/live.mjs) · [Manual workflow](../.github/workflows/live.yml)

On 27 December 2026, a clean Chrome profile loaded the school application on a standard Ubuntu runner. Its local llama.cpp server hosted the static build and Qwen3-1.7B Q8_0. No credentials, remote model API, replayed responses or network substitutions were used. The browser loaded the published North Mill manifest and network from raw.githubusercontent.com. East Studio was excluded by the consent form. All jobs were synthetic.

| Test | What actually ran | Observed result |
| --- | --- | --- |
| Ask North Mill alone | The user chose a shop. The coordinator was required to call that shop and its planner was required to call its own offer action. Both model responses supplied the requested arguments. Two further inference calls chose an explanation focus. | Four HTTP 200 responses in 26.746 seconds. Both agents chose cutting effort. The checked offer gave 3 originally, 6 with rotation, 9 of 24 permitted cuts and 6 panels still needed. |
| Ask which workshops are selected | The coordinator was offered its normal tools with no forced choice. It selected `website_read_request`. | Two HTTP 200 responses in 12.989 seconds. It identified only the mill. The request stayed at 12 and no new workshop reads occurred. |

The test measures two turns on one CPU runner. It gives no latency guarantee. The public Pages build uses the same application scripts with different school URLs. Visitors can use the rules without model access. The local inference choice appears only on the exact local origin below. A hosted provider needs the visitor’s own authorized key and may charge. This exercise does not establish that a hosted provider accepts a particular account, model or browser request. The sponsor’s scripted check is a separate test.

## What went wrong the first time

[The first real run](https://github.com/kiranrichdad-lab/before-the-cut/actions/runs/52078670411) executed the tool correctly. The generated explanation nevertheless implied the workshop could proceed. That claim had no basis in the simulation. This is why a successful HTTP response or tool invocation alone is insufficient evidence.

A direct workshop review now permits the model to choose coverage, layout or cutting effort. The browser renders the selected explanation using a verified offer. An unsupported choice is labelled as withheld and the verified numbers remain. General chat remains advisory. It rejects some common transaction claims, but may still be inaccurate. Neither path can modify a plan, place an order or commit a supplier. The test keeps separate assertions for the model’s tool arguments, privacy scope, results and displayed explanation.

## Reproduce locally

Use a trusted [llama.cpp release](https://github.com/ggml-org/llama.cpp/releases/tag/b13729) and the [official Qwen3-1.7B Q8_0 weights](https://huggingface.co/Qwen/Qwen3-1.7B-GGUF/blob/main/Qwen3-1.7B-Q8_0.gguf). The model is available separately under Apache-2.0. Neither it nor any inference server is bundled. The file is approximately 1.83 GB. Verify the weight digest against the publisher before use. The manual workflow also checks the release archive against the release metadata.

From the repository root, set the path to the model file and start the loopback-only server. The following builds with the two published sample destinations. For a completely local example, run the ordinary build without the two URL variables instead.

~~~sh
MILL_URL=https://raw.githubusercontent.com/kiranrichdad-lab/before-the-cut/main/site \
STUDIO_URL=https://kiranrichdad-lab.github.io/before-the-cut/site \
node tools/build.mjs
llama-server -m "$MODEL_FILE" -a qwen3-1.7b \
  --host 127.0.0.1 --port 8787 --path "$PWD/dist" \
  --jinja --reasoning off -c 8192 -np 1 -t 4 --temp 0 --seed 42
~~~

Open <http://127.0.0.1:8787/index.html>. Choose **Connect workshops**, leave only North Mill selected and choose **Load selected**. In **Model settings** choose **Local llama.cpp** and save for this tab. The local choice disables key entry. Select **Review offer** under North Mill, then **Ask North Mill**. Read the checked offer and **Inspect steps**. Try asking which workshops are selected in the ordinary question field.

For automation, while the server is running use the [browser test prerequisites](BROWSER-TESTS.md), set `CHROME` to the Chrome executable and run `node tests/live.mjs`. Stop the local server after testing. Avoid exposing an unauthenticated server on a shared network. The GitHub workflow stops its temporary server automatically and publishes only a synthetic test summary.
