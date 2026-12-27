"use strict";

function appendMeshVertices(values, vertices, faces, smooth) {
  // Average area-weighted face normals within each anatomical mesh.
  const normals = smooth ? vertices.map(() => [0, 0, 0]) : null;
  const triangles = [];
  for (const face of faces) {
    const [p, q, r] = face.map(index => vertices[index]);
    const [ux, uy, uz] = q.map((value, axis) => value - p[axis]);
    const [vx, vy, vz] = r.map((value, axis) => value - p[axis]);
    const normal = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const length = Math.hypot(...normal);
    if (!length) continue;
    triangles.push({ face, normal: normal.map(value => value / length) });
    if (!normals) continue;
    for (const index of face) {
      for (let axis = 0; axis < 3; axis++) normals[index][axis] += normal[axis];
    }
  }
  const unitNormals = normals?.map(normal => {
    const length = Math.hypot(...normal);
    return length ? normal.map(value => value / length) : null;
  });
  for (const { face, normal } of triangles) {
    for (const index of face) values.push(...vertices[index], ...(unitNormals?.[index] ?? normal));
  }
}

function createMeshRenderer(gl, groups) {
  function shader(type, source) {
    const handle = gl.createShader(type);
    gl.shaderSource(handle, source);
    gl.compileShader(handle);
    if (!gl.getShaderParameter(handle, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(handle));
    return handle;
  }
  const program = gl.createProgram();
  gl.attachShader(program, shader(gl.VERTEX_SHADER, `
    attribute vec3 aPos, aNormal;
    uniform vec3 uCenter, uRight, uUp, uDepth;
    uniform vec2 uScale;
    varying vec3 vNormal;
    void main() {
      vec3 p = aPos - uCenter;
      gl_Position = vec4(dot(p,uRight)*uScale.x,dot(p,uUp)*uScale.y,-dot(p,uDepth)*0.3,1.0);
      vNormal = aNormal;
    }
  `));
  gl.attachShader(program, shader(gl.FRAGMENT_SHADER, `
    precision mediump float;
    uniform vec3 uColor, uLight;
    varying vec3 vNormal;
    void main() {
      float light = 0.46 + 0.54 * abs(dot(normalize(vNormal), uLight));
      gl_FragColor = vec4(uColor * light, 1.0);
    }
  `));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));

  const buffers = Object.fromEntries(Object.entries(groups).map(([name, batches]) => [
    name, batches.map(({ meshes, color, smooth }) => {
      const values = [];
      for (const { vertices, faces } of meshes) appendMeshVertices(values, vertices, faces, smooth);
      const buffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(values), gl.STATIC_DRAW);
      return { buffer, color, count: values.length / 6 };
    }),
  ]));
  gl.clearColor(0, 0, 0, 0);
  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LEQUAL);
  const position = gl.getAttribLocation(program, "aPos");
  const normal = gl.getAttribLocation(program, "aNormal");
  const uniforms = Object.fromEntries(
    ["uCenter", "uRight", "uUp", "uDepth", "uColor", "uScale", "uLight"]
      .map(name => [name, gl.getUniformLocation(program, name)])
  );
  return (keys, center, { right, up, depth }, scaleX, scaleY) => {
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(program);
    gl.enableVertexAttribArray(position);
    gl.enableVertexAttribArray(normal);
    const light = depth.map((value, axis) => value + up[axis] * 0.48 - right[axis] * 0.28);
    const lightLength = Math.hypot(...light);
    for (const [name, value] of Object.entries({
      uCenter: center, uRight: right, uUp: up, uDepth: depth,
      uLight: light.map(component => component / lightLength),
    })) gl.uniform3fv(uniforms[name], value);
    gl.uniform2f(uniforms.uScale, scaleX, scaleY);
    for (const key of keys) {
      for (const { buffer, color, count } of buffers[key]) {
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.vertexAttribPointer(position, 3, gl.FLOAT, false, 24, 0);
        gl.vertexAttribPointer(normal, 3, gl.FLOAT, false, 24, 12);
        gl.uniform3fv(uniforms.uColor, color);
        gl.drawArrays(gl.TRIANGLES, 0, count);
      }
    }
  };
}
