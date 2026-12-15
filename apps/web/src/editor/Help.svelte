<script lang="ts">
  // Help (header, with or without Advanced): how to set the app up from scratch, then questions and
  // answers for when something goes wrong. Plain text only: nothing here changes the model.
  import { app } from './store.svelte';

  const QA: { q: string; a: string }[] = [
    { q: '"Windows protected your PC" when opening PNGTriggerPuppet.exe', a: 'The app isn\'t signed by a company. Click <b>More info</b>, then <b>Run anyway</b>. Windows only asks once.' },
    { q: 'Double-clicking PNGTriggerPuppet.exe shows no window', a: 'It\'s already running: double-click its tray icon next to the clock (click the <b>^</b> arrow if you don\'t see it).' },
    { q: '"Port 8765 is already in use"', a: 'Another copy of PNG-Trigger Puppet, or another program, is using it. Quit the other copy (tray icon → <b>Quit</b>) and open it again.' },
    { q: 'OBS shows nothing', a: 'PNG-Trigger Puppet must be running and have a model: open it before OBS. In OBS, open the Browser source\'s properties, check that Width is 1000 and Height is 1200, and press <b>Refresh cache of current page</b>.' },
    { q: 'The model looks small or blurry in OBS', a: 'Make it bigger in the Browser source\'s properties: raise <b>Width</b> and <b>Height</b> (start from 1000 and 1200) instead of stretching the source. The model fills that size.' },
    { q: 'A change doesn\'t show in OBS', a: 'Press <b>Save</b>. OBS updates by itself after every save.' },
    { q: 'The model doesn\'t react to my keys', a: 'Check them in <b>Keys</b> (without Advanced) or <b>Keybinds</b> (Advanced), then press <b>Save</b>.' },
    { q: 'The model reacts on the desktop but not in my game', a: 'The game probably runs as administrator, and Windows hides its key presses from normal apps. Quit PNG-Trigger Puppet, then right-click PNGTriggerPuppet.exe → <b>Run as administrator</b>.' },
    { q: 'The mic bar never moves', a: 'Windows is probably blocking the microphone: <b>Settings › Privacy</b> (Windows 11: <b>Privacy &amp; security</b>) <b>› Microphone</b>, turn on <b>"Let desktop apps access your microphone"</b>. Then check which microphone is picked.' },
    { q: 'The mouth opens at every little noise, or not when I talk', a: 'In the <b>Mic</b> menu, use <b>Set it up for me</b> again, or pick <b>Quiet</b>, <b>Normal</b> or <b>Noisy</b>. In Advanced, drag the microphone slider: the line is where talking starts.' },
    { q: 'The window opens in my web browser instead', a: 'It works the same there. For the app\'s own window, install Microsoft\'s free <b>Edge WebView2 Runtime</b>.' },
    { q: 'My antivirus warns about PNG-Trigger Puppet', a: 'It reads key presses to move the model, which some antivirus programs find suspicious. It only listens on this PC and sends nothing anywhere. Choose <b>Allow</b>.' },
    { q: 'Something looks wrong after an edit', a: '<b>Undo</b> (Ctrl+Z) before you save. A deleted model is in the Windows Recycle Bin.' },
    { q: '"Something in this model needs fixing" or "Problems · fix these to save"', a: 'The list says what to fix, usually in the Rig editor (<b>RIG</b> in Advanced). Until it\'s fixed, Save stays off, so nothing broken reaches OBS.' },
  ];
</script>

<div class="help">
  <article>
    <h1>Help</h1>
    <p class="lead">Five steps, about ten minutes, nothing to install: open one file, add your model, pick your keys, switch on the microphone and add one link to OBS. Questions and answers are at the end.</p>

    <h2>What you need</h2>
    <ul>
      <li>A Windows 10 or Windows 11 PC.</li>
      <li>OBS Studio, if you stream with it.</li>
      <li><b>PNGTriggerPuppet.exe</b>: one file, about 50 MB. There is nothing to install.</li>
      <li>Your model: a layered <b>.psd</b> of your character, a <b>.puppet</b> file someone made for you, or a few <b>.png</b> pictures.</li>
    </ul>
    <p>Keep PNGTriggerPuppet.exe in a folder it can stay in, such as Documents, not in Downloads or inside a .zip.</p>

    <h2>1 · Open it the first time</h2>
    <ol>
      <li>Double-click <b>PNGTriggerPuppet.exe</b>.</li>
      <li>If Windows shows <b>"Windows protected your PC"</b>, click <b>More info</b>, then <b>Run anyway</b>.</li>
      <li>If your antivirus asks about it, choose <b>Allow</b>.</li>
    </ol>
    <p>Closing the window doesn't stop the app: it keeps running as a tray icon next to the clock, and the model only moves in OBS while it runs. <b>Double-click</b> the icon to open the window again; <b>right-click → Quit</b> stops it. The tray menu also has <b>Copy OBS link</b> and <b>Open models folder</b>.</p>

    <h2>2 · Add your model</h2>
    <ol>
      <li>Without Advanced: <b>Model → Open a model file…</b> (or <b>Make one from pictures…</b>). Advanced: <b>Model → Import model…</b> or <b>New from PNGs…</b>.</li>
      <li>A .psd or pictures open the <b>Guide</b>, which asks what each part is (head, hair, tail, mouth, eyes, pupils, brows, still part) and where swinging parts hang from.</li>
      <li>Press <b>Save</b>. Nothing counts until you save; Ctrl+Z undoes.</li>
    </ol>
    <p>For a PSD, name its top-level groups <b>idle</b>, <b>reload</b> and <b>aim</b> to get those poses. A newer version of the same PSD can replace the art later with <b>RIG → Update art from PSD…</b> (Advanced): the setup stays.</p>

    <h2>3 · Pick your keys</h2>
    <ol>
      <li>Without Advanced: <b>Keys</b>. Advanced: <b>Keybinds</b>.</li>
      <li>Click a key button, then press the key or mouse button you use in the game (it works while the game is open; Esc cancels).</li>
      <li>Press <b>Save</b>.</li>
    </ol>

    <h2>4 · The microphone</h2>
    <ol>
      <li>Turn the microphone on (without Advanced: <b>Mic → Use my microphone</b>; Advanced: <b>Live → Microphone</b>) and press <b>Save</b>: it only starts after a save.</li>
      <li>Without Advanced: <b>Set it up for me</b> places the talking line from 3 seconds of quiet and 4 of talking. Advanced: drag the slider until the bar crosses the line only when you talk.</li>
      <li>Press <b>Save</b> again. Nothing is recorded.</li>
    </ol>

    <h2>5 · Show it in OBS</h2>
    <ol>
      <li>Copy the OBS link (without Advanced: <b>OBS → Copy the link for OBS</b>; Advanced: <b>Live → Copy OBS link</b>).</li>
      <li>In OBS: <b>+</b> under Sources → <b>Browser</b>, paste the link as the URL, set Width to 1000 and Height to 1200, OK.</li>
      <li>Drag it into place. To make it bigger, raise Width and Height in its properties instead of stretching it. The background is see-through: no green screen needed. Every Save updates OBS by itself.</li>
      <li>Open PNG-Trigger Puppet before OBS. If OBS shows nothing, press <b>Refresh cache of current page</b> in the source's properties.</li>
    </ol>

    <h2>Questions and answers</h2>
    {#each QA as item (item.q)}
      <details>
        <summary>{item.q}</summary>
        <p>{@html item.a}</p>
      </details>
    {/each}
    <p class="version">PNG-Trigger Puppet version {app.library.version ?? '?'}</p>
  </article>
</div>
