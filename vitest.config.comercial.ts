import {defineConfig} from 'vitest/config';
export default defineConfig({test:{include:['test/comercial/**/*.integration-spec.ts'],testTimeout:60000,hookTimeout:60000,fileParallelism:false}});
