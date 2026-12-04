import type { Renderer } from "pixi.js";
import type { SpineTexture } from "@esotericsoftware/spine-pixi-v7";

import { Program } from "pixi.js";
import { SceneSlotMesh } from "@/spine/SceneSlotMesh";

const vertex = `
attribute vec2 aVertexPosition;
attribute vec2 aTextureCoord;

uniform mat3 projectionMatrix;
uniform mat3 translationMatrix;
uniform mat3 uTextureMatrix;

varying vec2 vTextureCoord;

void main(void) {
    gl_Position = vec4((projectionMatrix * translationMatrix * vec3(aVertexPosition, 1.0)).xy, 0.0, 1.0);
    vTextureCoord = (uTextureMatrix * vec3(aTextureCoord, 1.0)).xy;
}
`;

const fragment = `
precision highp float;

varying vec2 vTextureCoord;

uniform sampler2D uSampler;
uniform vec4 uNativeColor;

void main(void) {
    gl_FragColor = texture2D(uSampler, vTextureCoord) * uNativeColor;
}
`;

export class UIAdditiveSlotMesh extends SceneSlotMesh {
    private readonly nativeColor = new Float32Array(4);
    private readonly uniformColor = new Float32Array(4);

    constructor(private readonly rawTextures: ReadonlyMap<SpineTexture, SpineTexture>) {
        super();

        this.shader.program = Program.from(vertex, fragment);
        this.shader.batchable = false;
        this.shader.uniforms.uNativeColor = this.uniformColor;
    }

    override updateFromSpineData(...args: Parameters<SceneSlotMesh["updateFromSpineData"]>): void {
        const texture = this.rawTextures.get(args[0]);
        if (!texture)
            throw new Error("Missing native additive Spine texture.");

        args[0] = texture;
        super.updateFromSpineData(...args);

        const vertices = args[3];
        const alpha = Math.floor(Math.max(0, Math.min(1, vertices[5])) * 255);

        for (let channel = 0; channel < 3; channel++)
            this.nativeColor[channel] = Math.floor(Math.max(0, Math.min(1, vertices[channel + 2])) * alpha) / 255;

        this.nativeColor[3] = alpha / 255;
        this.alpha = 1;
    }

    override _renderDefault(renderer: Renderer): void {
        const shader = this.shader;

        for (let channel = 0; channel < 4; channel++)
            this.uniformColor[channel] = this.nativeColor[channel] * this.worldAlpha;

        shader.update();
        renderer.batch.flush();

        shader.uniforms.translationMatrix = this.transform.worldTransform.toArray(true);

        renderer.shader.bind(shader);
        renderer.state.set(this.state);
        renderer.geometry.bind(this.geometry, shader);

        const gl = renderer.gl;

        try
        {
            gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
            renderer.geometry.draw(this.drawMode, this.size, this.start, this.geometry.instanceCount);
        }
        finally
        {
            renderer.state.reset();
        }
    }
}
