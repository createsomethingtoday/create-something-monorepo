// Runs for as long as the panel is open.
async function arrange() {
  const root = await webflow.getRootElement();
  const children = await root.getChildren();
  for (const el of children) {
    const styles = await el.getStyles();
    if (styles.length === 0) {
      const style = await webflow.createStyle(`badge-slot-${Date.now()}`);
      await el.setStyles([style]);
    }
  }
}

setInterval(arrange, 5000);
