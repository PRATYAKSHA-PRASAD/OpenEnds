import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dependencies } from '../lib/dependencies.mts';
const parse = (file: string, text: string) =>
  dependencies(file, text.split('\n')).map((r) => [r.line, r.pinned]);
test('requirement markers, ranges, wildcards and includes', () =>
  assert.deepEqual(
    parse(
      'requirements.txt',
      '# hi\nfoo[cli]==1.4.0 ; python_version>"3"\nbar>=3\nbaz==2.*\n-r other.txt',
    ),
    [
      [1, true],
      [2, false],
      [3, false],
      [4, false],
    ],
  ));
test('TOML skips project metadata and reads multiline specifications', () =>
  assert.deepEqual(
    parse(
      'pyproject.toml',
      '[project]\nversion="1.0"\ndependencies = [\n "numpy==1.2", "foo~=1.3"\n]\n[tool.poetry.dependencies]\nbar="2.3"',
    ),
    [
      [3, true],
      [3, false],
      [6, true],
    ],
  ));
test('Conda distinguishes channels, packages and pip subsections', () =>
  assert.deepEqual(
    parse(
      'environment.yml',
      'channels:\n  - conda-forge\ndependencies:\n - python=3.11.2\n - pip:\n   - pandas>=1',
    ),
    [
      [3, true],
      [5, false],
    ],
  ));
test('a mutable Docker tag is insufficient', () =>
  assert.deepEqual(parse('Dockerfile', 'FROM python:3.10\nFROM model@sha256:' + 'b'.repeat(64)), [
    [0, false],
    [1, true],
  ]));

test('Conda indentation ends pip and inline lists retain constraints', () => {
  assert.deepEqual(
    parse('environment.yml', 'dependencies:\n - pip:\n   - x==1.0\n - python=3.11.2'),
    [
      [2, true],
      [3, true],
    ],
  );
  assert.deepEqual(parse('environment.yml', 'dependencies: [python=3.12, foo>=2]'), [
    [0, true],
    [0, false],
  ]);
});
test('Poetry inline version tables distinguish ranges', () => {
  assert.deepEqual(
    parse(
      'pyproject.toml',
      '[tool.poetry.dependencies]\na = {version="1.2", optional=true}\nb={version="^2.0"}',
    ),
    [
      [1, true],
      [2, false],
    ],
  );
});
