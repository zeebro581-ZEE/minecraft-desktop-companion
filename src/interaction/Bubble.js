const MARGIN_PX = 12;
const GAP_PX = 18;
/** How long an answer stays up on its own; it is dismissed by hand before that. */
const LINGER_MS = 45_000;

/**
 * The pet's speech bubble. It follows the pet along the bottom of the screen and holds
 * whatever the pet has to say about what you copied.
 */
export class Bubble {
  constructor({ parent = document.body, onCopy = null } = {}) {
    this.isOpen = false;
    this.text = '';
    this.timer = null;
    this.onCopy = onCopy;

    this.el = document.createElement('div');
    this.el.className = 'bubble';
    this.el.innerHTML = `
      <div class="bubble__text"></div>
      <div class="bubble__actions">
        <button type="button" class="bubble__button bubble__copy">Copy</button>
        <button type="button" class="bubble__button bubble__close">Close</button>
      </div>
    `;
    this.body = this.el.querySelector('.bubble__text');
    this.copyButton = this.el.querySelector('.bubble__copy');
    this.copyButton.addEventListener('click', () => {
      this.onCopy?.(this.text);
      this.copyButton.textContent = 'Copied';
      setTimeout(() => (this.copyButton.textContent = 'Copy'), 1200);
    });
    this.el.querySelector('.bubble__close').addEventListener('click', () => this.close());
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') this.close();
    });
    parent.appendChild(this.el);
  }

  contains(node) {
    return this.el.contains(node);
  }

  thinking() {
    this.#show('…thinking', { copyable: false, linger: false });
  }

  say(text) {
    this.text = text;
    this.#show(text, { copyable: true, linger: true });
  }

  failed(text) {
    this.text = text;
    this.#show(text, { copyable: false, linger: true });
  }

  #show(text, { copyable, linger }) {
    this.body.textContent = text;
    this.copyButton.style.display = copyable ? '' : 'none';
    this.el.classList.toggle('bubble--quiet', !copyable);
    this.isOpen = true;
    this.el.classList.add('open');
    clearTimeout(this.timer);
    if (linger) this.timer = setTimeout(() => this.close(), LINGER_MS);
  }

  /** Sits just above the pet, nudged sideways so it never leaves the screen. */
  place(petX, petTopY) {
    if (!this.isOpen) return;
    const { offsetWidth: w, offsetHeight: h } = this.el;
    const x = Math.max(MARGIN_PX, Math.min(petX - w / 2, window.innerWidth - w - MARGIN_PX));
    const y = Math.max(MARGIN_PX, petTopY - h - GAP_PX);
    this.el.style.left = `${x}px`;
    this.el.style.top = `${y}px`;
  }

  close() {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.el.classList.remove('open');
    clearTimeout(this.timer);
  }
}
