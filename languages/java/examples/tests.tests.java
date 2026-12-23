import static org.junit.jupiter.api.Assertions.*;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

@Test
void addsTheNumbers() {
    assertEquals(6, total(1, 2, 3));
}

@Test
void theOrderDoesNotMatter() {
    assertEquals(total(1, 2, 3), total(3, 1, 2));
}

@Test
@DisplayName("the sum of nothing is zero")
void nothing() {
    assertEquals(0, total());
}
