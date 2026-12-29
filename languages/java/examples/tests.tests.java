import static org.junit.jupiter.api.Assertions.*;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

@Test
void eightPlayersNeedSeven() {
    assertEquals(7, matches(8));
}

@Test
void itNeedNotBeAPowerOfTwo() {
    assertEquals(99, matches(100));
}

@Test
@DisplayName("nobody plays when nobody comes")
void nobody() {
    assertEquals(0, matches(1));
    assertEquals(0, matches(0));
}
