import * as T from 'three';
import { config } from '../config';
import { flex, numberOf } from '../facts';

export const silver = new T.MeshStandardMaterial({ color: 0xb3b6ba, metalness: 0.83, roughness: 0.29 });
export const bearing = new T.MeshStandardMaterial({ color: 0x62666b, metalness: 0.86, roughness: 0.31 });
export const graphite = new T.MeshStandardMaterial({ color: 0x66696c, metalness: 0.7, roughness: 0.34 });
export const wire = new T.MeshBasicMaterial({
  color: 0xabb0b5,
  transparent: true,
  opacity: 0.09,
  wireframe: true,
  depthWrite: false,
});
export const glass = new T.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  vertexShader: `varying vec3 n; varying vec3 v; void main(){vec4 mv=modelViewMatrix*vec4(position,1.);n=normalMatrix*normal;v=-mv.xyz;gl_Position=projectionMatrix*mv;}`,
  fragmentShader: `varying vec3 n; varying vec3 v; void main(){float rim=pow(1.-abs(dot(normalize(n),normalize(v))),2.);gl_FragColor=vec4(vec3(.76,.81,.84),.07+.62*rim);}`,
});
export function skinMaterial() {
  const material = new T.MeshStandardMaterial({ color: 0x303236, roughness: 0.74, metalness: 0.12 });
  const heat = { value: new T.Vector3() },
    strength = { value: 0 },
    grid = { value: 0 };
  const tint = { value: new T.Color(config.accent) };
  const density = { value: 1000 / numberOf(flex.pitch) };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { hotPoint: heat, pressure: strength, gridOn: grid, density, tint });
    shader.vertexShader =
      'varying vec3 skinWorld; varying vec3 skinLocal;\n' +
      shader.vertexShader.replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
      skinWorld=(modelMatrix*vec4(transformed,1.)).xyz;skinLocal=position;`,
      );
    shader.fragmentShader =
      'varying vec3 skinWorld; varying vec3 skinLocal; uniform vec3 hotPoint,tint; uniform float pressure,gridOn,density;\n' +
      shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
      float d=distance(skinWorld,hotPoint)/(.022+.055*pressure);
      float glow=exp(-d*d*2.)*smoothstep(0.,.08,pressure);
      vec3 cell=abs(fract(skinLocal*density+.5)-.5);
      vec3 axis=abs(normalize(cross(dFdx(skinLocal),dFdy(skinLocal))));
      vec2 pair=axis.x>axis.y&&axis.x>axis.z?cell.yz:(axis.y>axis.z?cell.xz:cell.xy);
      float dots=1.-smoothstep(.11,.34,length(pair));
      totalEmissiveRadiance+=tint*(glow*1.7+gridOn*dots*.45);`,
      );
  };
  return { material, heat, strength, grid };
}
