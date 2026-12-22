%% SPDX-License-Identifier: MIT OR Apache-2.0
%% Fills a gap of AtomVM 0.7.0: a built-in function of OTP's `unicode'.
-module(avm_unicode).
-export([bin_is_7bit/1]).
bin_is_7bit(B) -> lists:all(fun(C) -> C < 128 end, erlang:binary_to_list(B)).
