export class MinimumQuoteCapacityExceeded extends RangeError {
  constructor(message) {
    super(message);
    this.name = "MinimumQuoteCapacityExceeded";
  }
}
