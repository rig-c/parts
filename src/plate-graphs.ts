import type { Graph } from './graphs.ts';

// ---------------------------------------------------------------------------
// the two background graphs
// ---------------------------------------------------------------------------

export interface LamaParams {
  seed: number;
  grow_px: number;
}

export interface CoreParams {
  seed: number;
  grow_px: number;
  steps: number;
  cfg: number;
  sampler: string;
  scheduler: string;
  denoise: number;
  prompt: string;
  negative: string;
}

export const CORE_DEFAULTS = { steps: 30, cfg: 6.0, sampler: 'euler_ancestral', scheduler: 'normal', denoise: 1.0, prompt: 'scenery, background, no humans', negative: 'person, figure, human, character, text, watermark' } as const;

/**
 * `lama`: LoadImage + LoadImageMask -> INPAINT_LoadInpaintModel ->
 * INPAINT_InpaintWithModel -> SaveImage (the comfyui-inpaint-nodes pack and
 * its LaMa model).
 */
export function lamaPlateGraph(painting: string, mask: string, model: string, p: LamaParams, prefix: string): Graph {
  return {
    '1': { class_type: 'LoadImage', inputs: { image: painting } },
    '2': { class_type: 'LoadImageMask', inputs: { image: mask, channel: 'red' } },
    '3': { class_type: 'INPAINT_LoadInpaintModel', inputs: { model_name: model } },
    '4': { class_type: 'INPAINT_InpaintWithModel', inputs: { inpaint_model: ['3', 0], image: ['1', 0], mask: ['2', 0], seed: p.seed } },
    '5': { class_type: 'SaveImage', inputs: { images: ['4', 0], filename_prefix: prefix } },
  };
}

/**
 * `core`: ComfyUI's own nodes only — the checkpoint, the two text encoders,
 * InpaintModelConditioning over the painting and the mask (noise masked),
 * KSampler, VAEDecode, SaveImage. The paste-back is `pasteInside`.
 */
export function corePlateGraph(painting: string, mask: string, checkpoint: string, p: CoreParams, prefix: string): Graph {
  return {
    '1': { class_type: 'LoadImage', inputs: { image: painting } },
    '2': { class_type: 'LoadImageMask', inputs: { image: mask, channel: 'red' } },
    '3': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: checkpoint } },
    '4': { class_type: 'CLIPTextEncode', inputs: { text: p.prompt, clip: ['3', 1] } },
    '5': { class_type: 'CLIPTextEncode', inputs: { text: p.negative, clip: ['3', 1] } },
    '6': { class_type: 'InpaintModelConditioning', inputs: { positive: ['4', 0], negative: ['5', 0], vae: ['3', 2], pixels: ['1', 0], mask: ['2', 0], noise_mask: true } },
    '7': {
      class_type: 'KSampler',
      inputs: { model: ['3', 0], seed: p.seed, steps: p.steps, cfg: p.cfg, sampler_name: p.sampler, scheduler: p.scheduler, denoise: p.denoise, positive: ['6', 0], negative: ['6', 1], latent_image: ['6', 2] },
    },
    '8': { class_type: 'VAEDecode', inputs: { samples: ['7', 0], vae: ['3', 2] } },
    '9': { class_type: 'SaveImage', inputs: { images: ['8', 0], filename_prefix: prefix } },
  };
}
