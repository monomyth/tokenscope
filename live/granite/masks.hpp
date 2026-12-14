// Included only by the private llama-graph.cpp. Request-owned values are
// uploaded as graph inputs, broadcast across all token rows, and applied
// before the learned output/down projections. Unmasked graphs are unchanged.
extern "C" const float *ts_mask_data(int layer, int kind);

class ts_gate_input final : public llm_graph_input_i {
  public:
    ts_gate_input(ggml_tensor *t, const float *data) : tensor(t), values(data) {}
    void set_input(const llama_ubatch *) override {
        ggml_backend_tensor_set(tensor, values, 0, ggml_nbytes(tensor));
    }
    bool can_reuse(const llm_graph_params &) override { return true; }

  private:
    ggml_tensor *tensor;
    const float *values;
};

static ggml_tensor *ts_gate(ggml_context *ctx, llm_graph_result *res, ggml_tensor *x, int layer,
                            int kind) {
    const float *values = ts_mask_data(layer, kind);
    if (!values)
        return x;
    GGML_ASSERT(x->ne[0] == (kind == 0 ? 2560 : 8192));
    auto *mask = ggml_new_tensor_1d(ctx, GGML_TYPE_F32, x->ne[0]);
    ggml_set_input(mask);
    ggml_format_name(mask, "ts_%s_%d", kind == 0 ? "heads" : "neurons", layer);
    res->add_input(std::make_unique<ts_gate_input>(mask, values));
    return ggml_mul(ctx, x, mask);
}
