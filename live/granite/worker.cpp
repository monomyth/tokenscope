#include "llama-ext.h"
// Instrumented local decoder for Granite 4.1 3B. The process owns one model
// and one sequence. It never opens a network socket or dispatches tools.
#include "llama.h"
#include "ggml-backend.h"
#include <nlohmann/json.hpp>
#include <algorithm>
#include <array>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <cstring>
#include <iostream>
#include <stdexcept>
#include <string>
#include <vector>
using json = nlohmann::json;
using namespace std;
constexpr int L = 40, H = 40, D = 2560, F = 8192, W = 64;
// This decoder has a single active sequence. A new run starts with no
// interventions, even if the process is reused after an earlier comparison.
struct Gates {
    array<vector<float>, L> heads, neurons;
    array<bool, L> disabled{};
    void mute(int layer, bool head, int index) {
        auto &row = (head ? heads : neurons)[layer];
        if (row.empty())
            row.assign(head ? D : F, 1.f);
        const int width = head ? W : 1;
        fill_n(row.begin() + index * width, width, 0.f);
    }
    explicit Gates(const json &edits) {
        if (!edits.is_array() || edits.size() > 12288)
            throw runtime_error("Invalid edit list");
        for (const auto &edit : edits) {
            const int layer = edit.at("layer").get<int>();
            if (layer < 0 || layer >= L)
                throw runtime_error("Invalid layer");
            const auto kind = edit.at("kind").get<string>();
            if (kind == "layer") {
                disabled[layer] = true;
                heads[layer].assign(D, 0.f);
                neurons[layer].assign(F, 0.f);
            } else {
                const int index = edit.at("index").get<int>();
                if ((kind != "head" && kind != "neuron") || index < 0 ||
                    index >= (kind == "head" ? H : F))
                    throw runtime_error("Invalid head or neuron");
                mute(layer, kind == "head", index);
            }
        }
    }
};
static Gates gates(json::array());
extern "C" const float *ts_mask_data(int layer, int kind) {
    if (layer < 0 || layer >= L)
        return nullptr;
    const auto &row = (kind == 0 ? gates.heads : gates.neurons)[layer];
    return row.empty() ? nullptr : row.data();
}

enum Kind { RESIDUAL, HEADS, GATED, WEIGHTS, MID, FF, ATTN, KINDS };
const char *keys[KINDS] = {"l_out",   "kqv_out", "ffn_swiglu", "kq_soft_max",
                           "ffn_inp", "ffn_out", "attn_out"};
static ggml_tensor *taps[L][KINDS];
static bool enabled = true;
// Called in graph construction before allocation. OUT flags reserve the
// original tensors, including across graph reuse. No per-node GPU readbacks.
extern "C" void ts_capture(ggml_tensor *t, const char *key, int il) {
    if (!enabled || il < 0 || il >= L)
        return;
    for (int k = 0; k < KINDS; ++k)
        if (strcmp(key, keys[k]) == 0) {
            if (k == FF && t->op == GGML_OP_ADD)
                break; // same name used again for the residual
            taps[il][k] = t;
            ggml_set_output(t);
            break;
        }
}
static void require(bool ok, const string &why) {
    if (!ok)
        throw runtime_error(why);
}
static void send(const json &msg) {
    cout << msg.dump(-1, ' ', false, json::error_handler_t::replace) << '\n';
    cout.flush();
}
static string piece(const llama_vocab *v, int id) {
    char buf[1024];
    int n = llama_token_to_piece(v, id, buf, sizeof(buf), 0, true);
    require(n >= 0, "Invalid vocabulary piece");
    return string(buf, n);
}
static vector<int> tokenize(const llama_vocab *v, const string &s) {
    vector<int> tokens(s.size() + 16);
    const int n = llama_tokenize(v, s.data(), s.size(), tokens.data(), tokens.size(), true, true);
    require(n >= 1 && n < 8192, "Prompt must fit in the 8192-token local window");
    tokens.resize(n);
    return tokens;
}
static string base64(const vector<uint16_t> &data) {
    static constexpr char chars[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    auto *bytes = reinterpret_cast<const unsigned char *>(data.data());
    size_t n = data.size() * 2;
    string s;
    s.reserve((n + 2) / 3 * 4);
    for (size_t i = 0; i < n; i += 3) {
        unsigned a = bytes[i] << 16;
        if (i + 1 < n)
            a |= bytes[i + 1] << 8;
        if (i + 2 < n)
            a |= bytes[i + 2];
        s += chars[a >> 18];
        s += chars[(a >> 12) & 63];
        s += i + 1 < n ? chars[(a >> 6) & 63] : '=';
        s += i + 2 < n ? chars[a & 63] : '=';
    }
    return s;
}
struct Frame {
    vector<uint16_t> summary, detail;
    vector<float> scratch;

    float maxErr = 0, addErr = 0;
    float *get(int l, int kind, int n) {
        auto *t = taps[l][kind];
        require(t && t->type == GGML_TYPE_F32 && ggml_is_contiguous(t) && ggml_nelements(t) == n,
                string("Invalid tensor ") + keys[kind] + " at layer " + to_string(l + 1));
        scratch.resize(n);
        ggml_backend_tensor_get(t, scratch.data(), 0, n * sizeof(float));
        return scratch.data();
    }
    void compact(const float *p, int n) {
        const auto start = detail.size();
        detail.resize(start + n);
        ggml_fp32_to_fp16_row(p, detail.data() + start, n);
    }
    void fp(float x) { summary.push_back(ggml_fp32_to_fp16(x)); }
    float norm(const float *v, int n) {
        double sum = 0;
        for (int i = 0; i < n; i++)
            sum += double(v[i]) * v[i];
        return sqrt(sum / n);
    }
    void bins(const float *v, int n, int count) {
        for (int i = 0; i < count; i++) {
            const int begin = i * n / count, end = (i + 1) * n / count;
            fp(norm(v + begin, end - begin));
        }
    }
    void collect(int positions, bool validate) {
        summary.clear();
        detail.clear();
        maxErr = addErr = 0;
        detail.reserve(L * (2 * D + F + H * positions));
        array<float, D> residual, prior{}, mid, ff;
        for (int l = 0; l < L; l++) {
            auto *res = get(l, RESIDUAL, D);
            copy_n(res, D, residual.data());
            compact(res, D);
            fp(norm(res, D));
            bins(res, D, 128);
            auto *heads = get(l, HEADS, D);
            if (!gates.heads[l].empty())
                for (int j = 0; j < D; j++)
                    if (!gates.heads[l][j])
                        require(heads[j] == 0, "Head mask validation failed");
            compact(heads, D);
            for (int i = 0; i < H; i++)
                fp(norm(heads + i * W, W));
            auto *act = get(l, GATED, F);
            if (!gates.neurons[l].empty())
                for (int j = 0; j < F; j++)
                    if (!gates.neurons[l][j])
                        require(act[j] == 0, "Neuron mask validation failed");
            compact(act, F);
            fp(norm(act, F));
            bins(act, F, 128);
            auto *tensor = taps[l][WEIGHTS];
            require(tensor && tensor->ne[0] >= positions && tensor->ne[1] == 1 && tensor->ne[2] == H,
                    "Unexpected attention axes");
            const int stride = tensor->ne[0];
            auto *weights = get(l, WEIGHTS, stride * H);
            for (int h = 0; h < H; h++) {
                auto *a = weights + h * stride;
                compact(a, positions);
                int best = 0;
                float peak = -1;
                double sum = 0;
                for (int j = 0; j < positions; j++) {
                    sum += a[j];
                    if (a[j] > peak) {
                        peak = a[j];
                        best = j;
                    }
                }
                require(isfinite(sum) && peak >= 0 && peak < 1.001, "Invalid attention probability");
                maxErr = max(maxErr, float(abs(sum - 1.0)));
                fp(peak);
                summary.push_back(best);
            }
            if (validate) {
                copy_n(get(l, MID, D), D, mid.begin());
                copy_n(get(l, FF, D), D, ff.begin());
                auto *att = get(l, ATTN, D);
                for (int j = 0; j < D; j++) {
                    if (gates.disabled[l])
                        require(att[j] == 0 && ff[j] == 0 && residual[j] == mid[j] &&
                                    (!l || residual[j] == prior[j]),
                                "Layer bypass validation failed");
                    const float v = residual[j] - (mid[j] + .22f * ff[j]);
                    addErr = max(addErr, abs(v) / (1 + abs(residual[j])));
                    if (l)
                        addErr =
                            max(addErr, abs(mid[j] - (prior[j] + .22f * att[j])) / (1 + abs(mid[j])));
                }
                prior = residual;
            }
        }
        require(maxErr < .004f, "Attention row failed normalization check");
        if (validate)
            require(addErr < .004f, "Residual sum check failed: " + to_string(addErr));
    }
};
static void decode(llama_context *ctx, int *tokens, int count) {
    require(llama_decode(ctx, llama_batch_get_one(tokens, count)) == 0, "llama_decode failed");
}
static void run(llama_context *ctx, const llama_vocab *v, const json &req, bool validate) {
    auto ids = tokenize(v, req.at("prompt"));
    // Across calls in one run, retain only the exact shared token prefix.
    // The final input always runs alone, including for the first emitted token.
    static vector<int> evaluated;
    static json last_edits = json::array();
    const json edits = req.value("edits", json::array());
    if (edits != last_edits) {
        require(req.value("reset", true), "Changing masks requires a new run");
        llama_synchronize(ctx);
        gates = Gates(edits);
        last_edits = edits;
        // Changing graph topology invalidates the previous graph and its mask pointers.
        require(llama_graph_reserve(ctx, 1, 1, 1) != nullptr, "Mask allocation failed");
    }
    int pos = 0;
    if (!req.value("reset", true)) {
        while (pos + 1 < (int)ids.size() && pos < (int)evaluated.size() && ids[pos] == evaluated[pos])
            ++pos;
    }
    if (pos == 0 || !llama_memory_seq_rm(llama_get_memory(ctx), 0, pos, -1)) {
        llama_memory_clear(llama_get_memory(ctx), true);
        pos = 0;
    }
    evaluated.assign(ids.begin(), ids.end() - 1);
    json pieces = json::array();
    for (auto id : ids)
        pieces.push_back(piece(v, id));
    send({{"kind", "context"},
          {"pieces", pieces},
          {"ids", ids},
          {"edits", edits},
          {"layers", L},
          {"heads", H},
          {"kvHeads", 8},
          {"width", D},
          {"ff", F},
          {"headWidth", W}});
    while (pos < (int)ids.size() - 1) {
        const int count = min(256, int(ids.size()) - pos - 1);
        decode(ctx, ids.data() + pos, count);
        pos += count;
    }
    llama_synchronize(ctx);
    // Prefill plans can alias temporary buffers. Re-reserve the single-token
    // plan with output flags before using the pinned pointers, even on reuse.
    require(llama_graph_reserve(ctx, 1, 1, 1) != nullptr, "Could not reserve decode graph");
    auto current = ids.back();
    const int limit = min(req.at("limit").get<int>(), 8192 - pos);
    const int vocab = llama_vocab_n_tokens(v);
    Frame f;
    auto start = chrono::steady_clock::now();
    int index = 0;
    for (; index < limit; index++, pos++) {
        decode(ctx, &current, 1);
        evaluated.push_back(current);
        const float *logits = llama_get_logits_ith(ctx, -1);
        require(logits, "No logits available");
        array<int, 4> best = {-1, -1, -1, -1};
        for (int j = 0; j < vocab; j++) {
            if (best[3] >= 0 && logits[j] <= logits[best[3]])
                continue;
            int k = 3;
            while (k > 0 && (best[k - 1] < 0 || logits[j] > logits[best[k - 1]])) {
                best[k] = best[k - 1];
                k--;
            }
            best[k] = j;
        }
        int next = best.front();
        require(isfinite(logits[next]), "Non-finite logits");
        if (llama_vocab_is_eog(v, next))
            break;
        double sum = 0;
        for (int j = 0; j < vocab; j++)
            sum += exp(double(logits[j]) - logits[next]);
        double logZ = log(sum) + logits[next];
        json top = json::array();
        for (int i : best)
            top.push_back({piece(v, i), logits[i] - logZ});
        json out = {{"kind", "token"}, {"id", next}, {"piece", piece(v, next)},  {"input", current},
                    {"pos", pos},      {"top", top}, {"lp", logits[next] - logZ}};
        if (enabled) {
            f.collect(pos + 1, validate);
            out["bins"] = base64(f.summary);
            out["rowError"] = f.maxErr;
            out["addError"] = f.addErr;
            out["bytes"] = f.detail.size() * 2;
        }
        send(out);
        if (enabled) {
            cout.write(reinterpret_cast<char *>(f.detail.data()), f.detail.size() * 2);
            cout.flush();
        }
        current = next;
    }
    const auto ns =
        chrono::duration_cast<chrono::nanoseconds>(chrono::steady_clock::now() - start).count();
    send({{"kind", "end"}, {"reason", index == limit ? "length" : "stop"}, {"ns", ns}, {"count", index}});
}
int main(int argc, char **argv) {
    llama_model *model = nullptr;
    llama_context *ctx = nullptr;
    try {
        require(argc >= 2, "Missing model file");
        enabled = argc < 3 || string(argv[2]) != "--plain";
        llama_log_set(
            [](enum ggml_log_level lvl, const char *s, void *) {
                if (lvl == GGML_LOG_LEVEL_ERROR)
                    fputs(s, stderr);
            },
            nullptr);
        llama_backend_init();
        auto mp = llama_model_default_params();
        mp.n_gpu_layers = 999;
        model = llama_model_load_from_file(argv[1], mp);
        require(model, "Cannot load Granite weights");
        require(llama_model_n_embd(model) == D && llama_model_n_head(model) == H &&
                    llama_model_n_layer(model) == L && llama_model_n_head_kv(model) == 8,
                "Granite architecture mismatch");
        auto *v = llama_model_get_vocab(model);
        auto cp = llama_context_default_params();
        cp.n_ctx = 8192;
        cp.n_batch = 256;
        cp.n_ubatch = 256;
        cp.n_seq_max = 1;
        cp.flash_attn_type = LLAMA_FLASH_ATTN_TYPE_DISABLED;
        ctx = llama_init_from_model(model, cp);
        require(ctx, "Cannot create Granite context");
        string line;
        while (getline(cin, line))
            run(ctx, v, json::parse(line), true);
    } catch (const exception &ex) {
        send({{"kind", "error"}, {"message", ex.what()}});
        if (ctx)
            llama_free(ctx);
        if (model)
            llama_model_free(model);
        llama_backend_free();
        return 1;
    }
    llama_free(ctx);
    llama_model_free(model);
    llama_backend_free();
}
