// Run: node ai-api-failure.test.cjs
// Executes the real Code.gs with in-memory Apps Script service doubles.
// No network requests, real credentials, spreadsheet writes or triggers.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, 'Code.gs'), 'utf8');

const minute = 60000;
const start = Date.parse('2026-12-24T22:00:00+08:00');
const success = {
  code: 200,
  body: {
    choices: [{ message: { content: 'Mock insight: sensor reading received.' } }],
    usage: { prompt_tokens: 500, completion_tokens: 100, total_tokens: 600 }
  }
};
const httpError = code => ({code, body:{error:{message:'Simulated HTTP ' + code}}});

function fixture(response = success, hasKey = true) {
  let now = start;
  let nextResponse = response;
  let calls = 0, held = false;
  const logs = [], sheets = new Map(), properties = new Map();
  if (hasKey) properties.set('GROQ_API_KEY', 'TEST_ONLY');
  properties.set('DEVICE_TOKEN', 'TEST_DEVICE');
  const prop = {
    getProperty: key => properties.get(key) ?? null,
    setProperty: (key, value) => properties.set(key, String(value))
  };

  class Clock extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return now; }
  }

  // Spreadsheet double: real JavaScript logic is exercised, but Sheets
  // formulas are stored as text, not evaluated.
  function makeSheet(name, rows = []) {
    const sheet = {
      rows,
      appendRow(row) { rows.push(Array.from(row)); },
      getLastRow() { return rows.length; },
      getMaxRows() { return 5000; },
      insertRowsAfter() {},
      getRange(row, col, n = 1, m = 1) {
        return {
          getValues() {
            return Array.from({length:n}, (_,i) =>
              Array.from({length:m}, (_,j) => rows[row-1+i]?.[col-1+j] ?? ''));
          },
          getValue() { return this.getValues()[0][0]; },
          setValues(values) {
            assert.equal(values.length, n);
            values.forEach((v,i) => {
              assert.equal(v.length,m);
              rows[row-1+i] ??= [];
              v.forEach((x,j) => { rows[row-1+i][col-1+j] = x; });
            });
          }
        };
      }
    };
    sheets.set(name, sheet);
    return sheet;
  }

  // Synthetic readings, sampled every 10 minutes.
  makeSheet('Sheet1', [
    ['Timestamp','Temperature (°C)','Humidity (%)'],
    ...Array.from({length:60}, (_,i) => [
      new Clock(start - (60-i)*10*minute), 30+(i%5)*0.1, 42+(i%3)
    ])
  ]);

  const sandbox = {
    Date: Clock,
    PropertiesService: { getScriptProperties: () => prop },
    LockService: { getScriptLock: () => ({
      waitLock() { assert.equal(held,false); held = true; },
      releaseLock() { assert.equal(held,true); held = false; }
    }) },
    SpreadsheetApp: {
      openById: () => ({
        getSheetByName: name => sheets.get(name) ?? null,
        insertSheet: name => makeSheet(name)
      }),
      flush() {}
    },
    Utilities: {
      formatDate(date, timezone) {
        assert.equal(timezone,'Asia/Kuala_Lumpur');
        return new Date(+date+8*60*minute).toISOString().slice(0,19).replace('T',' ');
      }
    },
    Logger: { log: x => logs.push(String(x)) },
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput: content => ({
        getContent: () => content,
        setMimeType() { return this; }
      })
    },
    UrlFetchApp: {
      fetch(url, options) {
        assert.equal(url, 'https://api.groq.com/openai/v1/chat/completions');
        assert.equal(options.headers.Authorization,'Bearer TEST_ONLY');
        assert.equal(options.muteHttpExceptions,true);
        assert.ok(JSON.parse(options.payload).messages.length);
        calls++; now += 200;
        if(nextResponse.throw) throw new Error('Simulated connection failure');
        return {
          getResponseCode: () => nextResponse.code,
          getContentText: () => nextResponse.raw ?? JSON.stringify(nextResponse.body)
        };
      }
    }
  };
  vm.createContext(sandbox);
  vm.runInContext(source,sandbox,{filename:'Code.gs'});
  return {
    api: sandbox,
    properties, sheets, logs,
    get now() { return now; },
    get calls() { return calls; },
    get locked() { return held; },
    advance(ms) { now += ms; },
    respond(value) { nextResponse = value; },
    rows(name) { return sheets.get(name)?.rows.slice(1) ?? []; },
    cooldown() { return Number(properties.get('AI_AFTER') || 0) - now; }
  };
}

function verifyFailure(f, pattern, code, expectedCooldown) {
  assert.throws(() => f.api.instantInsight(), pattern);
  assert.equal(f.calls,1);
  assert.equal(f.rows('AI_Usage').length,1);
  assert.equal(f.rows('AI_Usage')[0][3],code);
  assert.equal(f.rows('AI_Insights').length,0);
  assert.equal(f.cooldown(),expectedCooldown);
  assert.equal(f.locked,false);
}

const tests = [];
function test(name, run) { tests.push([name, run]); }

test('Missing key: rejected before API request', () => {
  const f = fixture(success,false);
  assert.throws(() => f.api.instantInsight(),/GROQ_API_KEY is missing/);
  assert.equal(f.calls,0);
  assert.equal(f.rows('AI_Usage').length,0);
  assert.equal(f.rows('AI_Insights').length,0);
});

test('HTTP 401: error recorded, no insight saved', () => {
  verifyFailure(fixture(httpError(401)),/Groq HTTP 401/,401,minute-200);
});

test('HTTP 429: 15-minute cooldown and blocked immediate retry', () => {
  const f = fixture(httpError(429));
  verifyFailure(f,/Groq HTTP 429/,429,15*minute);
  assert.throws(() => f.api.instantInsight(),/AI cooldown active/);
  assert.equal(f.calls,1);
  assert.equal(f.rows('AI_Usage').length,1);
  assert.equal(f.locked,false);
});

test('HTTP 503: 15-minute cooldown, successful retry after expiry', () => {
  const f = fixture(httpError(503));
  verifyFailure(f,/Groq HTTP 503/,503,15*minute);
  f.respond(success);
  f.advance(15*minute);
  assert.match(f.api.instantInsight(),/Mock insight/);
  assert.equal(f.calls,2);
  assert.equal(f.rows('AI_Usage')[1][3],200);
  assert.equal(f.rows('AI_Usage')[1][6],600);
  assert.equal(f.rows('AI_Insights').length,1);
  assert.equal(f.locked,false);
});

test('Connection failure: HTTP 0 logged, no insight saved', () => {
  verifyFailure(fixture({throw:true}),/GroqCloud connection failed/,0,minute-200);
});

test('Malformed JSON response: logged and rejected', () => {
  verifyFailure(fixture({code:200,raw:'not-json'}),/Invalid GroqCloud JSON response/,200,minute-200);
});

test('HTTP 200 with empty response: logged and rejected', () => {
  verifyFailure(fixture({code:200,body:{choices:[]}}),/No usable AI response/,200,minute-200);
});

test('During AI outage, authenticated sensor logging and 24-row forecasting still work', () => {
  const f = fixture(httpError(503));
  verifyFailure(f,/Groq HTTP 503/,503,15*minute);
  const oldCount = f.rows('Sheet1').length;
  const reading = {timestamp:Math.floor(f.now/1000),temperature:30.5,humidity:43};
  const e = {postData:{contents:JSON.stringify({token:'TEST_DEVICE',readings:[reading]})}};
  const reply = JSON.parse(f.api.doPost(e).getContent());
  assert.equal(reply.status,'success');
  assert.equal(reply.saved,1);
  assert.equal(f.rows('Sheet1').length,oldCount+1);
  f.api.generateForecasts();
  assert.equal(f.rows('Forecasts').length,24);
  assert.equal(f.rows('Forecast_History').length,1);
  assert.equal(f.calls,1);
  assert.equal(f.locked,false);
});

test('Scheduled job failure remains pending and completes after recovery', () => {
  const f = fixture(httpError(503));
  assert.throws(() => f.api.aiSchedule(),/Groq HTTP 503/);
  assert.equal(f.properties.has('DONE_daily'),false);
  assert.equal(f.rows('AI_Insights').length,0);
  f.advance(60*minute);
  f.respond(success);
  f.api.aiSchedule();
  assert.equal(f.properties.get('DONE_daily'),'2026-12-24');
  assert.equal(f.rows('AI_Insights').length,1);
  assert.equal(f.rows('AI_Insights')[0][1],'daily');
  assert.equal(f.calls,2);
});

let passed = 0;
for (const [name, run] of tests) {
  try { run(); passed++; console.log('PASS:',name); }
  catch (error) { console.error('FAIL:',name,'\n',error); }
}
console.log(passed + '/' + tests.length + ' tests passed (simulated services).');
if(passed !== tests.length) process.exitCode=1;
