// Registry of renderers. To add one: implement RendererAdapter in src/renderers/<id>/ and list it here.
import type { RendererAdapter } from "./types";
import { babylonUnityAdapter } from "./babylon-unity/adapter";

export const renderers: Record<string, RendererAdapter> = {
    [babylonUnityAdapter.id]: babylonUnityAdapter,
};

export const DEFAULT_RENDERER = babylonUnityAdapter.id;

export type { RendererAdapter, PreviewHost, PreviewEffect, PreviewStats, AdapterIssue, CameraView, FramePoint, MountOptions, PreviewSkin, SkinLayer, SkinTexture } from "./types";
