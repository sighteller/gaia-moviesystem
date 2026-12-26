import {createRecordingHandler} from './recording-handler.js';
Deno.serve(createRecordingHandler({env:Deno.env}));
