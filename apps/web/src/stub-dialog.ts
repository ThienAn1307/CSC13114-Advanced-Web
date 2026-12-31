/** jsdom has <dialog> but not the methods that open and close it. For tests only. */
export function stubDialog() {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
}
